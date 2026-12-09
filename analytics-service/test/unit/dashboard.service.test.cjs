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
    { _id: 'on-time', status: 'DONE', dueDate: deadline, completedAt: deadline, completedResult: { submittedBy: 'b' } },
    { _id: 'due-now', status: 'IN_PROGRESS', dueDate: dueNow },
    { _id: 'no-deadline' },
    { _id: 'no-completion-date', status: 'DONE', dueDate: deadline, assigneeId: 'unverified' },
  ];
  const service = new DashboardService({
    db: {
      collection(name) {
        assert.equal(name, 'tasks');
        return {
          aggregate(pipeline) {
            assert.deepEqual(pipeline[0], {
              $match: { projectId: { $in: ['project-a'] }, deletedAt: null },
            });
            return tasks;
          },
        };
      },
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
  ]);
});

test('DashboardModule integrates with CommonModule (AuthenticationGuard + ProjectMembershipGuard + named work connection)', async () => {
  require('reflect-metadata');
  const { createServer } = require('node:http');
  const { Global, Module } = require('@nestjs/common');
  const { NestFactory } = require('@nestjs/core');
  const { getConnectionToken } = require('@nestjs/mongoose');

  const origAuthUrl = process.env.AUTH_SERVICE_URL;
  const origWorkspaceUrl = process.env.WORKSPACE_SERVICE_URL;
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

  const workspaceServer = createServer((req, res) => {
    if (req.url === '/projects/project-ok/members/me?requireExistingProject=true') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { userId: 'user-1', role: 'MEMBER' } }));
      return;
    }
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Forbidden' }));
  });

  await new Promise((r) => authServer.listen(0, '127.0.0.1', r));
  await new Promise((r) => workspaceServer.listen(0, '127.0.0.1', r));

  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${authServer.address().port}`;
  process.env.WORKSPACE_SERVICE_URL = `http://127.0.0.1:${workspaceServer.address().port}`;
  process.env.MONGO_URI = 'mongodb://localhost:27017/groupwork_analytics_test';

  let app;
  try {
    const { CommonModule } = require('../../dist/common/common.module');
    const { DashboardModule } = require('../../dist/modules/dashboard/dashboard.module');

    const mockWorkConnection = {
      db: {
        collection(name) {
          assert.equal(name, 'tasks');
          return {
            aggregate() {
              return [
                {
                  _id: 't1',
                  title: 'Task 1',
                  status: 'DONE',
                  dueDate: new Date('2026-11-30T10:00:00Z'),
                  completedAt: new Date('2026-11-30T09:00:00Z'),
                  assigneeId: 'user-1',
                },
              ];
            },
          };
        },
      },
    };

    class MockWorkDbModule {}
    Global()(MockWorkDbModule);
    Module({
      providers: [{ provide: getConnectionToken('work'), useValue: mockWorkConnection }],
      exports: [getConnectionToken('work')],
    })(MockWorkDbModule);

    class DashboardHttpTestModule {}
    Module({
      imports: [CommonModule, MockWorkDbModule, DashboardModule],
    })(DashboardHttpTestModule);

    app = await NestFactory.create(DashboardHttpTestModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    const baseUrl = await app.getUrl();

    const unauth = await fetch(`${baseUrl}/analytics/projects/project-ok/dashboard`);
    assert.equal(unauth.status, 401);

    const spoofed = await fetch(`${baseUrl}/analytics/projects/project-ok/dashboard`, {
      headers: { Authorization: 'Bearer member-token', 'x-user-id': 'other-user' },
    });
    assert.equal(spoofed.status, 401);

    const forbidden = await fetch(`${baseUrl}/analytics/projects/project-forbidden/dashboard`, {
      headers: { Authorization: 'Bearer member-token', 'x-user-id': 'user-1' },
    });
    assert.equal(forbidden.status, 403);

    for (const headers of [
      { Authorization: 'Bearer member-token', 'x-user-id': 'user-1' },
      { Authorization: 'Bearer member-token' },
    ]) {
      const ok = await fetch(`${baseUrl}/analytics/projects/project-ok/dashboard`, { headers });
      assert.equal(ok.status, 200);
      const body = await ok.json();
      assert.equal(body.statusCode, 200);
      assert.equal(body.data.projectId, 'project-ok');
      assert.equal(body.data.totalTasks, 1);
      assert.equal(body.data.completionRate, 100);
      assert.deepEqual(body.data.tasksByMember, []);
    }
  } finally {
    if (app) await app.close();
    authServer.closeAllConnections();
    workspaceServer.closeAllConnections();
    await new Promise((r) => authServer.close(r));
    await new Promise((r) => workspaceServer.close(r));
    if (origAuthUrl === undefined) delete process.env.AUTH_SERVICE_URL;
    else process.env.AUTH_SERVICE_URL = origAuthUrl;
    if (origWorkspaceUrl === undefined) delete process.env.WORKSPACE_SERVICE_URL;
    else process.env.WORKSPACE_SERVICE_URL = origWorkspaceUrl;
    if (origMongoUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = origMongoUri;
  }
});
