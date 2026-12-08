const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DashboardService } = require('../../dist/modules/dashboard/services/dashboard.service');

test('dashboard counts each task once while tracking the two kinds of lateness', async (t) => {
  const now = new Date('2026-11-30T12:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const deadline = new Date('2026-11-29T12:00:00Z');
  const dueNow = new Date();
  const tasks = [
    { _id: 'overdue', status: 'REVIEW', dueDate: deadline, assigneeIds: ['a', 'a', 'b'], assigneeId: 'a' },
    { _id: 'late', status: 'COMPLETED', dueDate: deadline, completedAt: dueNow, assigneeId: 'replacement', completedByUserId: 'a' },
    { _id: 'on-time', status: 'DONE', dueDate: deadline, completedAt: deadline, completedByUserId: 'b' },
    { _id: 'due-now', status: 'IN_PROGRESS', dueDate: dueNow },
    { _id: 'no-deadline' },
    { _id: 'no-completion-date', status: 'DONE', dueDate: deadline, assigneeId: 'unverified' },
  ];
  const service = new DashboardService({
    async getProjectTasks(projectId) {
      assert.equal(projectId, 'project-a');
      return tasks;
    },
  });

  const stats = await service.getDashboard('project-a', true);

  assert.equal(stats.generatedAt, now.toISOString());
  assert.equal(stats.totalTasks, 6);
  assert.deepEqual(stats.tasksByStatus, { todo: 1, inProgress: 1, review: 1, done: 3 });
  assert.equal(stats.completionRate, 50);
  assert.equal(stats.overdueTasks.count, 1);
  assert.equal(stats.overdueTasks.tasks[0].taskId, 'overdue');
  assert.equal(stats.overdueTasks.tasks[0].daysOverdue, 1);
  assert.equal(stats.completedLateTasks.count, 1);
  assert.equal(stats.completedLateTasks.tasks[0].taskId, 'late');
  assert.equal(stats.completedLateTasks.tasks[0].daysLate, 1);
  assert.deepEqual(stats.tasksByMember, [
    { userId: 'a', total: 2, done: 1, overdue: 1, completedLate: 1 },
    { userId: 'b', total: 2, done: 1, overdue: 1, completedLate: 0 },
    { userId: 'unverified', total: 1, done: 1, overdue: 0, completedLate: 0 },
  ]);
});

test('DashboardModule integrates with CommonModule (AuthenticationGuard + ProjectMembershipGuard + WorkClient)', async () => {
  require('reflect-metadata');
  const { createServer } = require('node:http');
  const { AxiosError } = require('axios');
  const { HttpService } = require('@nestjs/axios');
  const { Module } = require('@nestjs/common');
  const { NestFactory } = require('@nestjs/core');

  const origAuthUrl = process.env.AUTH_SERVICE_URL;
  const origWorkspaceUrl = process.env.WORKSPACE_SERVICE_URL;
  const origBoardUrl = process.env.BOARD_SERVICE_URL;
  const origInternalToken = process.env.INTERNAL_SERVICE_TOKEN;
  const origMongoUri = process.env.MONGO_URI;

  const authServer = createServer((req, res) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    res.writeHead(token === 'member-token' ? 200 : 401, { 'Content-Type': 'application/json' });
    res.end(
      token === 'member-token'
        ? JSON.stringify({
            statusCode: 200,
            data: { valid: true, user: { id: 'user-1', role: 'USER', tokenType: 'AccessToken' } },
          })
        : JSON.stringify({ statusCode: 401, message: 'Unauthorized' }),
    );
  });

  await new Promise((r) => authServer.listen(0, '127.0.0.1', r));

  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${authServer.address().port}`;
  process.env.WORKSPACE_SERVICE_URL = 'http://workspace.test';
  process.env.BOARD_SERVICE_URL = 'http://board.test';
  process.env.INTERNAL_SERVICE_TOKEN = 'test-internal-token';
  process.env.MONGO_URI = 'mongodb://localhost:27017/groupwork_analytics_test';

  let app;
  try {
    const { CommonModule } = require('../../dist/common/common.module');
    const { DashboardModule } = require('../../dist/modules/dashboard/dashboard.module');

    class DashboardHttpTestModule {}
    Module({
      imports: [CommonModule, DashboardModule],
    })(DashboardHttpTestModule);

    app = await NestFactory.create(DashboardHttpTestModule, { logger: false });
    const httpService = app.get(HttpService);
    const readHeader = (headers, name) => {
      if (!headers) return undefined;
      if (typeof headers.get === 'function') return headers.get(name);
      const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
      return entry ? entry[1] : undefined;
    };
    httpService.axiosRef.defaults.adapter = async (config) => {
      if (config.url === 'http://workspace.test/projects/project-ok/members/me?requireExistingProject=true') {
        assert.equal(readHeader(config.headers, 'authorization'), 'Bearer member-token');
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { userId: 'user-1', role: 'MEMBER' } },
        };
      }
      if (typeof config.url === 'string' && config.url.startsWith('http://workspace.test/')) {
        throw new AxiosError('Forbidden', AxiosError.ERR_BAD_REQUEST, config, null, {
          status: 403,
          statusText: 'Forbidden',
          headers: {},
          config,
          data: { message: 'Forbidden' },
        });
      }
      if (config.url === 'http://board.test/internal/projects/project-ok/tasks') {
        assert.equal(readHeader(config.headers, 'x-internal-token'), 'test-internal-token');
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: [
              {
                _id: 't1',
                title: 'Task 1',
                status: 'DONE',
                dueDate: '2026-11-30T10:00:00.000Z',
                completedAt: '2026-11-30T09:00:00.000Z',
                assigneeId: 'user-1',
              },
            ],
          },
        };
      }
      throw new Error(`Unexpected upstream request: ${config.url}`);
    };

    await app.listen(0, '127.0.0.1');
    const baseUrl = await app.getUrl();

    // 1. Missing token -> 401
    const unauth = await fetch(`${baseUrl}/analytics/projects/project-ok/dashboard`);
    assert.equal(unauth.status, 401);

    // 2. Spoofed x-user-id mismatching verified Bearer identity -> 401
    const spoofed = await fetch(`${baseUrl}/analytics/projects/project-ok/dashboard`, {
      headers: { Authorization: 'Bearer member-token', 'x-user-id': 'other-user' },
    });
    assert.equal(spoofed.status, 401);

    // 3. Non-member project -> 403
    const forbidden = await fetch(`${baseUrl}/analytics/projects/project-forbidden/dashboard`, {
      headers: { Authorization: 'Bearer member-token', 'x-user-id': 'user-1' },
    });
    assert.equal(forbidden.status, 403);

    // 4. Valid Gateway request (matching x-user-id) AND direct Bearer request (no x-user-id) -> 200 envelope
    for (const headers of [
      { Authorization: 'Bearer member-token', 'x-user-id': 'user-1' },
      { Authorization: 'Bearer member-token' },
    ]) {
      const ok = await fetch(`${baseUrl}/analytics/projects/project-ok/dashboard`, { headers });
      assert.equal(ok.status, 200);
      const body = await ok.json();
      assert.equal(body.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.projectId, 'project-ok');
      assert.equal(body.data.totalTasks, 1);
      assert.equal(body.data.completionRate, 100);
      assert.deepEqual(body.data.tasksByMember, []);
    }
  } finally {
    if (app) await app.close();
    authServer.closeAllConnections();
    await new Promise((r) => authServer.close(r));
    if (origAuthUrl === undefined) delete process.env.AUTH_SERVICE_URL;
    else process.env.AUTH_SERVICE_URL = origAuthUrl;
    if (origWorkspaceUrl === undefined) delete process.env.WORKSPACE_SERVICE_URL;
    else process.env.WORKSPACE_SERVICE_URL = origWorkspaceUrl;
    if (origBoardUrl === undefined) delete process.env.BOARD_SERVICE_URL;
    else process.env.BOARD_SERVICE_URL = origBoardUrl;
    if (origInternalToken === undefined) delete process.env.INTERNAL_SERVICE_TOKEN;
    else process.env.INTERNAL_SERVICE_TOKEN = origInternalToken;
    if (origMongoUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = origMongoUri;
  }
});
