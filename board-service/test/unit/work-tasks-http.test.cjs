require('reflect-metadata');
const assert = require('node:assert/strict');
const test = require('node:test');
const { Module, ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken, getModelToken } = require('@nestjs/mongoose');
const { ProjectRole } = require('../../dist/common/access/project-access.types');
const { WorkspaceClient } = require('../../dist/common/clients/workspace.client');
const { WorkTaskRepository } = require('../../dist/modules/work-shared/work-task.repository');
const { TaskDependencyController } = require('../../dist/modules/task-dependencies/controllers/task-dependency.controller');
const { TaskDependencyService } = require('../../dist/modules/task-dependencies/services/task-dependency.service');
const { TaskBlockerController } = require('../../dist/modules/task-blockers/controllers/task-blocker.controller');
const { TaskBlockerService } = require('../../dist/modules/task-blockers/services/task-blocker.service');
const { TaskBlockerEntity } = require('../../dist/modules/task-blockers/schemas/task-blocker.schema');
const { TaskExtensionController } = require('../../dist/modules/task-extensions/controllers/task-extension.controller');
const { TaskExtensionService } = require('../../dist/modules/task-extensions/services/task-extension.service');
const { ExtensionRequestEntity } = require('../../dist/modules/task-extensions/schemas/extension-request.schema');
const { RequirementController } = require('../../dist/modules/project-requirements/controllers/requirement.controller');
const { RequirementService } = require('../../dist/modules/project-requirements/services/requirement.service');
const { RequirementEntity } = require('../../dist/modules/project-requirements/schemas/requirement.schema');

async function startApp(state) {
  const tasks = new Map(state.tasks.map((t) => [t.id, t]));
  const repo = {
    requireActive: async (_p, id) => {
      const t = tasks.get(id);
      if (!t || t.deleted) {
        const { NotFoundException } = require('@nestjs/common');
        throw new NotFoundException('Task was not found in this project');
      }
      return t;
    },
    listProject: async () => [...tasks.values()],
    setDependencies: async (_p, id, ids) => {
      tasks.get(id).dependsOnTaskIds = ids;
    },
  };
  const requirements = [];
  const requirementModel = {
    create: async (doc) => {
      const saved = { ...doc, _id: `req-${requirements.length + 1}`, createdAt: new Date(), updatedAt: new Date() };
      requirements.push(saved);
      return { toObject: () => saved };
    },
  };
  let seq = 0;
  const connection = {
    collection: (name) => {
      assert.equal(name, 'requirement_counters');
      return { findOneAndUpdate: async () => ({ seq: ++seq }) };
    },
  };
  const unused = {};

  class TestModule {}
  Module({
    controllers: [TaskDependencyController, TaskBlockerController, TaskExtensionController, RequirementController],
    providers: [
      TaskDependencyService,
      TaskBlockerService,
      TaskExtensionService,
      RequirementService,
      { provide: WorkTaskRepository, useValue: repo },
      { provide: getModelToken(TaskBlockerEntity.name), useValue: unused },
      { provide: getModelToken(ExtensionRequestEntity.name), useValue: unused },
      { provide: getModelToken(RequirementEntity.name), useValue: requirementModel },
      { provide: getConnectionToken(), useValue: connection },
      {
        provide: WorkspaceClient,
        useValue: {
          getProjectMembership: async () => ({ userId: state.access.userId, role: state.access.role, roleName: state.access.role, permissions: [], projectStatus: 'ACTIVE' }),
          getProjectRole: async () => state.access.role,
        },
      },
    ],
  })(TestModule);

  const app = await NestFactory.create(TestModule, { logger: false, abortOnError: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/work/projects/p1`;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-user-id': state.access.userId, authorization: 'Bearer test' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return { app, call, tasks, requirements };
}

const owner = { userId: 'owner-1', userName: 'O', role: ProjectRole.OWNER, authorization: 'Bearer t' };
const member = { ...owner, userId: 'member-1', role: ProjectRole.MEMBER };

function t(id, extra = {}) {
  return { id, title: id, status: 'TODO', assigneeIds: ['member-1'], dueDate: null, dependsOnTaskIds: [], deleted: false, ...extra };
}

test('HTTP: dependencies PUT/GET/DELETE with cycle rejection and DTO validation', async () => {
  const state = { access: member, tasks: [t('a'), t('b'), t('c', { dependsOnTaskIds: ['a'] })] };
  const { app, call } = await startApp(state);
  try {
    let res = await call('PUT', '/tasks/a/dependencies', { prerequisiteTaskIds: ['b'] });
    assert.equal(res.status, 200);
    assert.equal(res.body.blocked, true);
    assert.deepEqual(res.body.blockingTaskIds, ['b']);

    res = await call('PUT', '/tasks/a/dependencies', { prerequisiteTaskIds: ['c'] });
    assert.equal(res.status, 409, 'a -> c -> a is a cycle');

    res = await call('PUT', '/tasks/a/dependencies', { prerequisiteTaskIds: 'b' });
    assert.equal(res.status, 400, 'must be an array');
    res = await call('PUT', '/tasks/a/dependencies', { prerequisiteTaskIds: ['b'], hack: true });
    assert.equal(res.status, 400, 'unknown fields rejected');

    res = await call('GET', '/tasks/b/dependencies');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.dependents.map((d) => d.taskId), ['a']);

    res = await call('DELETE', '/tasks/a/dependencies/b');
    assert.equal(res.status, 200);
    assert.equal(res.body.blocked, false);

    res = await call('GET', '/tasks/zzz/dependencies');
    assert.equal(res.status, 404);

    res = await call('GET', '/dependencies/issues');
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.total, 'number');
  } finally {
    await app.close();
  }
});

test('HTTP: requirement create assigns REQ codes and validates input', async () => {
  const state = { access: owner, tasks: [] };
  const { app, call } = await startApp(state);
  try {
    let res = await call('POST', '/requirements', { title: 'Đăng nhập email PTIT', priority: 'HIGH' });
    assert.equal(res.status, 201);
    assert.equal(res.body.code, 'REQ-001');
    assert.equal(res.body.accepted, false);
    res = await call('POST', '/requirements', { title: 'Đổi mật khẩu' });
    assert.equal(res.body.code, 'REQ-002');
    assert.equal(res.body.priority, 'NONE');
    res = await call('POST', '/requirements', { title: '', priority: 'SUPER' });
    assert.equal(res.status, 400);
  } finally {
    await app.close();
  }
});

test('HTTP: role guard runs first, then DTO validation, before any database access', async () => {
  const state = { access: member, tasks: [t('a')] };
  const { app, call } = await startApp(state);
  try {
    let res = await call('POST', '/tasks/a/extension-requests', { requestedDueDate: 'next week', reason: 'x' });
    assert.equal(res.status, 400);
    res = await call('POST', '/tasks/a/extension-requests/r1/decision', { decision: 'APPROVED' });
    assert.equal(res.status, 403, 'only Owner decides extensions');
    res = await call('POST', '/requirements', { title: 'x' });
    assert.equal(res.status, 403, 'only Owner manages requirements');
    state.access = { ...member, userId: 'viewer-1', role: ProjectRole.VIEWER };
    res = await call('PUT', '/tasks/a/dependencies', { prerequisiteTaskIds: [] });
    assert.equal(res.status, 403, 'viewer cannot edit dependencies');
    res = await call('GET', '/tasks/a/dependencies');
    assert.equal(res.status, 200, 'viewer can read');
    state.access = owner;
    res = await call('POST', '/tasks/a/extension-requests/r1/decision', { decision: 'MAYBE' });
    assert.equal(res.status, 400);
    res = await call('POST', '/tasks/a/blockers', { title: '' });
    assert.equal(res.status, 400);
    res = await call('GET', '/blockers?status=WHATEVER');
    assert.equal(res.status, 400);
  } finally {
    await app.close();
  }
});
