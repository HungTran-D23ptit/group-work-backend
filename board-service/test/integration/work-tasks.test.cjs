const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const test = require('node:test');
const { MongoClient, ObjectId } = require('mongodb');

const replicaUri = process.env.WORK_TASK_TEST_MONGO_URI;

test('Work tasks through Gateway with a real MongoDB replica set', { skip: !replicaUri }, async (t) => {
  const client = new MongoClient(replicaUri, { serverSelectionTimeoutMS: 1500 });
  await client.connect();
  const hello = await client.db('admin').command({ hello: 1 });
  assert.ok(hello.setName && hello.isWritablePrimary, 'Use an isolated writable MongoDB replica set');

  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const workName = `work_test_${suffix}`;
  const workspaceName = `workspace_test_${suffix}`;
  const reportsName = `reports_test_${suffix}`;
  const activityName = `activity_test_${suffix}`;
  const uri = (name) => {
    const value = new URL(replicaUri);
    value.pathname = `/${name}`;
    return value.toString();
  };
  const work = client.db(workName);
  const workspace = client.db(workspaceName);
  const reports = client.db(reportsName);
  const activity = client.db(activityName);
  const project = 'main-project';
  const otherProject = 'other-project';
  const apps = [];
  const auth = createServer((req, res) => {
    try {
      const user = jwt.verify(req.headers.authorization.slice(7), secret);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { valid: true, user: { id: user.id, role: 'USER', tokenType: 'AccessToken' } } }));
    } catch {
      res.writeHead(401).end();
    }
  });
  t.after(async () => {
    for (const app of apps.reverse()) await app.close();
    if (auth.listening) {
      auth.closeAllConnections();
      await new Promise((resolve) => auth.close(resolve));
    }
    try {
      for (const db of [activity, reports, workspace, work]) await db.dropDatabase();
    } finally {
      await client.close();
    }
  });

  const { NestFactory } = require('@nestjs/core');
  const { ValidationPipe } = require('@nestjs/common');
  const jwt = require('../../../api-gateway/node_modules/jsonwebtoken');
  const secret = 'work-task-test-secret';
  await new Promise((resolve) => auth.listen(0, '127.0.0.1', resolve));
  process.env.JWT_SECRET = secret;
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${auth.address().port}`;
  process.env.REDIS_URL = 'redis://127.0.0.1:1';
  process.env.WORK_MONGO_URI = uri(workName);
  process.env.TASK_REPORTS_DB = reportsName;
  process.env.ACTIVITY_OUTBOX_INTERVAL_MS = '0';
  process.env.INTERNAL_SERVICE_TOKEN = 'work-task-activity-test';
  process.env.ACTIVITY_MONGO_URI = uri(activityName);
  process.env.NODE_ENV = 'test';

  await workspace.collection('project_members').insertMany([
    { projectId: project, userId: 'owner', role: 'OWNER' },
    { projectId: project, userId: 'alice', role: 'MEMBER' },
    { projectId: project, userId: 'bob', role: 'MEMBER' },
    { projectId: project, userId: 'viewer', role: 'VIEWER' },
    { projectId: project, userId: 'departed', role: 'MEMBER', deletedAt: new Date() },
    { projectId: otherProject, userId: 'owner', role: 'OWNER' },
    { projectId: otherProject, userId: 'outsider', role: 'MEMBER' },
  ]);
  await workspace.collection('projects').insertMany(
    [project, otherProject].map((_id) => ({ _id, status: 'ACTIVE' })),
  );
  await work.collection('tasks').insertMany([
    { _id: 'legacy', projectId: project, code: 'TASK-000041', title: 'Legacy',
      status: 'TODO', assigneeIds: ['alice', 'bob'], dueDate: new Date('2026-12-01T01:00:00Z') },
    { _id: 'other-task', projectId: otherProject, status: 'TODO', dueDate: new Date('2026-12-01T01:00:00Z') },
  ]);

  async function start(factory, appModule, setup, port = 0) {
    const app = await factory.create(appModule, { logger: false, abortOnError: false });
    apps.push(app);
    if (setup) setup(app);
    await app.listen(port, '127.0.0.1');
    return app.getUrl();
  }

  const workspaceFactory = require('../../../workspace-service/node_modules/@nestjs/core').NestFactory;
  process.env.MONGO_URI = uri(workspaceName);
  process.env.WORKSPACE_SERVICE_URL = await start(workspaceFactory, require('../../../workspace-service/dist/app.module').AppModule);
  const activityFactory = require('../../../activity-service/node_modules/@nestjs/core').NestFactory;
  const activityCommon = require('../../../activity-service/node_modules/@nestjs/common');
  process.env.ACTIVITY_SERVICE_URL = await start(
    activityFactory,
    require('../../../activity-service/dist/app.module').AppModule,
    (app) => app.useGlobalPipes(new activityCommon.ValidationPipe({
      whitelist: true, transform: true, forbidNonWhitelisted: true,
    })),
  );
  const boardModule = require('../../dist/app.module').AppModule;
  const setupBoard = (app) => {
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  };
  process.env.BOARD_SERVICE_URL = await start(NestFactory, boardModule, setupBoard);
  let boardApp = apps.at(-1);
  const analyticsFactory = require('../../../analytics-service/node_modules/@nestjs/core').NestFactory;
  const analyticsCommon = require('../../../analytics-service/node_modules/@nestjs/common');
  process.env.MONGO_URI = uri(reportsName);
  const analyticsModule = require('../../../analytics-service/dist/app/app.module').AppModule;
  process.env.ANALYTICS_SERVICE_URL = await start(analyticsFactory, analyticsModule, (app) => {
    app.useGlobalPipes(new analyticsCommon.ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  });
  const gatewayFactory = require('../../../api-gateway/node_modules/@nestjs/core').NestFactory;
  const gateway = await start(gatewayFactory, require('../../../api-gateway/dist/app.module').AppModule);

  async function api(method, path, options = {}) {
    const { user = 'owner', body, status, projectId = project, headers } = options;
    const token = jwt.sign({ id: user }, secret);
    const url = path.startsWith('/api/') ? path : `/api/work/projects/${projectId}${path}`;
    const response = await fetch(gateway + url, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = response.status === 204 ? undefined : await response.json();
    if (status) assert.equal(response.status, status, `${method} ${url}: ${JSON.stringify(data)}`);
    return { status: response.status, body: data };
  }

  const dates = { startDate: '2026-12-01', dueDate: '2026-12-01' };
  const create = async (title, { assigneeId, ...options } = {}) =>
    (await api('POST', '/tasks', { body: { title, ...dates, assigneeId }, status: 201, ...options })).body;
  const detail = async (id, user) => (await api('GET', `/tasks/${id}`, { user, status: 200 })).body;
  const assign = (id, version, assigneeId, options = {}) =>
    api('PATCH', `/tasks/${id}/assignee`, { body: { version, assigneeId }, status: 200, ...options });
  const reopen = (id, version, options = {}) =>
    api('POST', `/tasks/${id}/reopen`, { body: { version, reason: 'Follow-up work' }, status: 200, ...options });
  const remove = (id, version, options = {}) => api('DELETE', `/tasks/${id}?version=${version}`, options);

  const legacy = await detail('legacy', 'viewer');
  assert.deepEqual(legacy.assigneeIds, ['alice', 'bob']);
  assert.equal(legacy.version, 1);
  const normalized = await assign('legacy', 1, 'bob');
  assert.deepEqual(normalized.body.assigneeIds, ['bob']);
  const migrated = (await api('GET', '/tasks/other-task', { projectId: otherProject, status: 200 })).body;
  assert.equal(migrated.version, 1);
  assert.match(migrated.code, /^TASK-[0-9]{6,}$/);

  await api('POST', '/tasks', { user: 'viewer', body: { title: 'Denied', ...dates }, status: 403 });
  for (const dueDate of ['2026-11-30', '2026-02-30']) {
    await api('POST', '/tasks', { body: { title: 'Invalid', ...dates, dueDate }, status: 400 });
  }
  await api('POST', '/tasks', { body: { title: 'No due date', startDate: dates.startDate }, status: 400 });
  await api('POST', '/tasks', { body: { title: 'Multiple assignees', ...dates, assigneeIds: ['alice', 'bob'] }, status: 400 });
  await api('POST', '/tasks', { user: 'alice', body: { title: 'Delegation', ...dates, assigneeId: 'bob' }, status: 403 });
  await api('POST', '/tasks', { body: { title: 'Assign Viewer', ...dates, assigneeId: 'viewer' }, status: 403 });

  const tasks = await Promise.all(Array.from({ length: 8 }, (_, index) => create(`Task ${index}`, { user: 'alice' })));
  assert.equal(new Set(tasks.map((task) => task.code)).size, tasks.length);
  assert.ok(tasks.every((task) => Number(task.code.split('-')[1]) > 41));
  const task = tasks[0];
  const storedTask = await work.collection('tasks').findOne({ _id: new ObjectId(task.id) });
  assert.equal(storedTask.assigneeId, 'alice');
  assert.equal('assigneeIds' in storedTask, false);
  assert.deepEqual(storedTask.dependsOnTaskIds, []);
  await api('GET', `/tasks/${task.id}`, { projectId: otherProject, status: 404 });
  await api('PATCH', `/tasks/${task.id}`, { user: 'alice', body: { version: 1, priority: 'HIGH' }, status: 403 });
  const edits = await Promise.all(['First edit', 'Second edit'].map((title) =>
    api('PATCH', `/tasks/${task.id}`, { user: 'alice', body: { version: 1, title } })));
  assert.deepEqual(edits.map((result) => result.status).sort(), [200, 409]);
  assert.equal(edits.find((result) => result.status === 409).body.currentVersion, 2);
  assert.equal(edits.find((result) => result.status === 409).body.code, 'TASK_VERSION_CONFLICT');
  await api('PATCH', `/tasks/${task.id}`, { body: { version: 2, dueDate: dates.dueDate }, status: 400 });
  for (const user of ['viewer', 'departed', 'outsider']) await assign(task.id, 2, user, { status: 403 });
  await assign(task.id, 2, 'bob', { user: 'bob', status: 403 });
  const same = await assign(task.id, 2, 'alice', { user: 'alice' });
  assert.equal(same.body.version, 2);

  const result = await api('POST', `/tasks/${task.id}/results`, { user: 'alice', body: { summary: 'Alice finished' }, status: 201 });
  assert.equal(result.body.assigneeIdAtSubmission, 'alice');
  assert.equal(result.body.dueDateAtSubmission, '2026-12-01T16:59:59.999Z');
  await api('POST', `/tasks/${task.id}/results/${result.body.id}/reviews`, { body: { decision: 'APPROVED' }, status: 200 });
  assert.equal((await detail(task.id)).completedByUserId, 'alice');
  await reports.collection('reports').insertOne({
    projectId: project,
    snapshot: { dataSource: 'BOARD', tasks: [{ id: task.id, assigneeId: 'alice' }] },
  });
  await reopen(task.id, 4);
  await assign(task.id, 5, 'bob');
  const retained = await api('GET', `/tasks/${task.id}/results/${result.body.id}`, { status: 200 });
  assert.equal(retained.body.submittedBy, 'alice');
  assert.equal(retained.body.assigneeIdAtSubmission, 'alice');
  assert.equal((await detail(task.id)).assigneeId, 'bob');
  assert.equal((await detail(task.id)).completedByUserId, null);
  const history = (await api('GET', `/tasks/${task.id}/history?limit=20`, { user: 'viewer', status: 200 })).body.items;
  assert.deepEqual(history.map((entry) => entry.action), [
    'REASSIGNED', 'REOPENED', 'RESULT_APPROVED', 'RESULT_SUBMITTED', 'UPDATED', 'CREATED',
  ]);
  assert.deepEqual(history[0].changes.assignees, { before: ['alice'], after: ['bob'] });
  assert.equal(history[0].occurredAt, (await detail(task.id)).assignedAt);
  assert.equal(history[1].reason, 'Follow-up work');
  assert.deepEqual(history.at(-1).changes.assigneeId, { before: null, after: 'alice' });

  await work.collection('tasks').insertMany([
    { _id: 'predecessor', projectId: project, status: 'DONE', assigneeId: 'alice' },
    { _id: 'dependent', projectId: project, status: 'IN_PROGRESS', assigneeId: 'alice', dependsOnTaskIds: ['predecessor'] },
    { _id: 'leaf', projectId: project, status: 'COMPLETED', dependsOnTaskIds: ['dependent'] },
    { _id: 'blocked', projectId: project, status: 'DONE', dependsOnTaskIds: ['missing'] },
  ]);
  const pending = await api('POST', '/tasks/dependent/results', { user: 'alice', body: { summary: 'Waiting for review' }, status: 201 });
  const blockedReopen = await reopen('predecessor', 1, { status: 409 });
  assert.deepEqual(blockedReopen.body.completedDependentTaskIds, ['leaf']);
  const missing = await reopen('blocked', 1, { status: 409 });
  assert.deepEqual(missing.body.blockedByTaskIds, ['missing']);
  await work.collection('tasks').updateOne({ _id: 'leaf' }, { $set: { status: 'IN_PROGRESS' } });
  const reopened = await reopen('predecessor', 1);
  assert.deepEqual(reopened.body.affectedTaskIds, ['dependent']);
  const dependent = await detail('dependent');
  assert.equal(dependent.status, 'REVIEW');
  assert.deepEqual(dependent.blockedByTaskIds, ['predecessor']);
  const dependency = await remove('predecessor', 2, { status: 409 });
  assert.deepEqual(dependency.body.blockers, [{ type: 'DEPENDENT_TASKS', count: 1, taskIds: ['dependent'] }]);
  const pendingReview = `/tasks/dependent/results/${pending.body.id}/reviews`;
  await api('POST', pendingReview, { body: { decision: 'APPROVED' }, status: 409 });
  const prerequisiteResult = await api('POST', '/tasks/predecessor/results', {
    user: 'alice', body: { summary: 'Prerequisite is done again' }, status: 201,
  });
  await api('POST', `/tasks/predecessor/results/${prerequisiteResult.body.id}/reviews`, {
    body: { decision: 'APPROVED' }, status: 200,
  });
  await api('POST', pendingReview, { body: { decision: 'APPROVED' }, status: 200 });

  const free = await create('Removable', { assigneeId: 'bob' });
  assert.equal(free.assigneeId, 'bob');
  await remove(free.id, 1, { status: 204 });
  await api('GET', `/tasks/${free.id}`, { status: 404 });
  await api('GET', `/tasks/${free.id}/history`, { user: 'viewer', status: 404 });
  const deleted = await api('GET', `/tasks/${free.id}/history`, { status: 200 });
  assert.equal(deleted.body.items[0].action, 'DELETED');
  const calendar = (await api('GET', '/task-calendar?from=2026-12-01&to=2026-12-01', { user: 'viewer', status: 200 })).body;
  assert.equal(calendar.items.find((item) => item.id === 'legacy').startDate, '2026-12-01');
  assert.ok(!calendar.items.some((item) => ['other-task', free.id].includes(item.id)));

  const withReferences = await create('Has links');
  await work.collection('requirements').insertOne({ _id: 'requirement', projectId: project });
  const evidence = await api('POST', '/evidence/link', { body: {
    title: 'Evidence', taskId: withReferences.id, url: 'https://example.test/evidence', requirementIds: ['requirement'],
  }, status: 201 });
  assert.ok(evidence.body.id);
  const evidenceBlock = await remove(withReferences.id, 2, { status: 409 });
  assert.deepEqual(evidenceBlock.body.blockers.map((entry) => entry.type), ['REQUIREMENTS', 'EVIDENCE']);
  const resultBlock = await remove(task.id, 6, { status: 409 });
  assert.deepEqual(resultBlock.body.blockers.map((entry) => entry.type), ['TASK_RESULTS', 'REPORTS']);

  const evidenceRace = await create('Evidence race');
  const [attachRace, deleteRace] = await Promise.all([
    api('POST', '/evidence/link', { body: {
      title: 'Concurrent evidence', taskId: evidenceRace.id, url: 'https://example.test/evidence',
    } }),
    remove(evidenceRace.id, 1),
  ]);
  if (deleteRace.status === 204) assert.equal(attachRace.status, 404);
  else {
    assert.equal(attachRace.status, 201);
    assert.equal(deleteRace.body.code, 'TASK_VERSION_CONFLICT');
    await remove(evidenceRace.id, 2, { status: 409 });
  }

  const rollback = await create('Rollback test', { user: 'alice' });
  await work.command({ collMod: 'task_history', validator: { $nor: [{ taskId: rollback.id, action: 'RESULT_SUBMITTED' }] } });
  await api('POST', `/tasks/${rollback.id}/results`, { user: 'alice', body: { summary: 'Must roll back' }, status: 500 });
  const unchanged = await detail(rollback.id);
  assert.equal(unchanged.status, 'TODO');
  assert.equal(unchanged.version, 1);
  assert.equal(await work.collection('task_results').countDocuments({ taskId: rollback.id }), 0);

  await t.test('checklist enforces the project and task state, keeps history, and does not complete tasks', async () => {
    const task = await create('Checklist acceptance', { user: 'alice' });
    const path = `/tasks/${task.id}/checklist`;
    const add = (version, options = {}) => api('POST', path, { body: { version, title: 'Verify output' }, ...options });
    await workspace.collection('projects').updateOne({ _id: project }, { $set: { deletedAt: new Date() } });
    const missingProject = await add(1, { status: 404 });
    assert.match(missingProject.body.message, /Project was not found/);
    await workspace.collection('projects').updateOne({ _id: project }, { $unset: { status: '', deletedAt: '' } });
    await add(1, { status: 503 });
    await workspace.collection('projects').updateOne({ _id: project }, { $set: { status: 'ARCHIVED' } });
    assert.equal((await add(1, { status: 409 })).body.code, 'PROJECT_NOT_ACTIVE');
    await add(1, { user: 'viewer', status: 403 });
    const empty = await api('GET', path, { user: 'viewer', status: 200 });
    assert.deepEqual(empty.body, { items: [], progress: { completed: 0, total: 0, percent: 0 }, version: 1 });

    await workspace.collection('projects').updateOne({ _id: project }, { $set: { status: 'ACTIVE' } });
    await add(1, { user: 'bob', status: 403 });
    await add(1, { user: 'outsider', status: 403 });
    const writes = await Promise.all([add(1, { user: 'alice' }), add(1, { user: 'alice' })]);
    assert.deepEqual(writes.map((entry) => entry.status).sort(), [201, 409]);
    const checklist = writes.find((entry) => entry.status === 201).body;
    const taskItem = checklist.items[0];
    assert.equal(taskItem.createdBy, 'alice');
    assert.equal(taskItem.updatedAt, taskItem.createdAt);
    const conflict = writes.find((entry) => entry.status === 409).body;
    assert.equal(conflict.code, 'TASK_VERSION_CONFLICT');
    assert.equal(conflict.currentVersion, 2);

    const itemPath = `${path}/${taskItem.id}`;
    const patch = (body, options) => api('PATCH', itemPath, { body, ...options });
    await patch({ version: 2 }, { status: 400 });
    await patch({ version: 2, completed: 'true' }, { status: 400 });
    const stateBefore = await detail(task.id);
    const done = (await patch({ version: 2, title: '  Verified  ', completed: true }, { status: 200 })).body;
    assert.deepEqual(done.progress, { completed: 1, total: 1, percent: 100 });
    assert.equal(done.items[0].title, 'Verified');
    assert.equal(done.items[0].updatedBy, 'owner');
    assert.equal(done.items[0].createdBy, 'alice');
    const stateAfter = await detail(task.id);
    for (const key of ['status', 'completedAt', 'approvedAt', 'approvedBy', 'completedByUserId']) {
      assert.equal(stateAfter[key], stateBefore[key]);
    }
    assert.equal(await work.collection('task_results').countDocuments({ taskId: task.id }), 0);
    const same = await patch({ version: 3, completed: true }, { status: 200 });
    assert.equal(same.body.version, 3);
    const undone = await patch({ version: 3, completed: false }, { status: 200 });
    assert.equal(undone.body.progress.percent, 0);
    const renamed = await patch({ version: 4, title: 'Verified again' }, { status: 200 });
    assert.equal(renamed.body.items[0].title, 'Verified again');
    const deleted = (await api('DELETE', `${itemPath}?version=5`, { status: 200 })).body;
    assert.deepEqual(deleted.progress, empty.body.progress);
    const history = (await api('GET', `/tasks/${task.id}/history`, { status: 200 })).body.items;
    assert.deepEqual(history.map((entry) => entry.action), [
      'CHECKLIST_ITEM_DELETED', 'CHECKLIST_ITEM_UPDATED', 'CHECKLIST_ITEM_TOGGLED',
      'CHECKLIST_ITEM_TOGGLED', 'CHECKLIST_ITEM_ADDED', 'CREATED',
    ]);
    assert.equal(history[0].actorId, 'owner');
    assert.equal(history[1].occurredAt, renamed.body.items[0].updatedAt);
    assert.equal(history[0].changes.checklistItems.before[0].id, taskItem.id);
    const lockedTask = await detail('dependent');
    const locked = await api('POST', '/tasks/dependent/checklist', {
      body: { version: lockedTask.version, title: 'Denied' }, status: 409,
    });
    assert.equal(locked.body.code, 'TASK_STATE_CONFLICT');
  });

  await t.test('labels stay in their project and combined filters read the shared task list', async () => {
    const labelBody = { name: '  Tài   liệu  ' };
    const simultaneous = await Promise.all([
      api('POST', '/labels', { body: labelBody }),
      api('POST', '/labels', { body: { name: 'TÀI LIỆU'.normalize('NFD') } }),
    ]);
    assert.deepEqual(simultaneous.map((entry) => entry.status).sort(), [201, 409]);
    assert.equal(simultaneous.find((entry) => entry.status === 409).body.code, 'LABEL_NAME_CONFLICT');
    const label = simultaneous.find((entry) => entry.status === 201).body;
    assert.equal(label.color, '#3B82F6');
    const other = (await api('POST', '/labels', { projectId: otherProject, body: labelBody, status: 201 })).body;
    const keep = (await api('POST', '/labels', { body: { name: 'Keep' }, status: 201 })).body;
    await api('POST', '/labels', { user: 'alice', body: labelBody, status: 403 });
    const renamed = await api('PATCH', `/labels/${label.id}`, { body: { name: 'Release', color: '#0000ff' }, status: 200 });
    assert.equal(renamed.body.color, '#0000FF');
    const duplicate = await api('PATCH', `/labels/${label.id}`, { body: { name: '  KEEP ' }, status: 409 });
    assert.equal(duplicate.body.code, 'LABEL_NAME_CONFLICT');
    const labels = (await api('GET', '/labels', { user: 'viewer', status: 200 })).body;
    assert.deepEqual(labels.items.map((item) => item.id), [keep.id, label.id]);

    const task = await create('Report [alpha].*', { user: 'alice' });
    const taskLabels = `/tasks/${task.id}/labels`;
    const select = (labelIds, options = {}) => api('PUT', taskLabels, {
      user: 'alice', body: { labelIds, version: 1 }, ...options,
    });
    await select([other.id], { status: 404 });
    await select([label.id], { user: 'bob', status: 403 });
    await select([label.id], { user: 'viewer', status: 403 });
    const assigned = await select([keep.id, label.id, label.id.toUpperCase()], { status: 200 });
    assert.deepEqual(assigned.body, { labelIds: [keep.id, label.id], version: 2 });

    const newObjectId = new ObjectId();
    await workspace.collection('project_members').insertOne({ projectId: newObjectId, userId: 'owner', role: 'OWNER' });
    await workspace.collection('projects').insertOne({ _id: newObjectId, status: 'ACTIVE' });
    const canonicalProject = newObjectId.toHexString();
    const uppercaseProject = canonicalProject.toUpperCase();
    const canonicalLabel = await api('POST', '/labels', {
      projectId: canonicalProject, body: { name: 'Canonical' }, status: 201,
    });
    const alias = await api('POST', '/labels', {
      projectId: uppercaseProject, body: { name: 'canonical' }, status: 409,
    });
    assert.equal(alias.body.code, 'LABEL_NAME_CONFLICT');
    const aliasTask = await create('Task with an ObjectId project', { projectId: canonicalProject });
    await api('PUT', `/tasks/${aliasTask.id}/labels`, {
      projectId: canonicalProject, body: { labelIds: [canonicalLabel.body.id], version: 1 }, status: 200,
    });
    await api('DELETE', `/labels/${canonicalLabel.body.id}`, { projectId: uppercaseProject, status: 204 });
    const detached = await api('GET', `/tasks/${aliasTask.id}`, { projectId: canonicalProject, status: 200 });
    assert.deepEqual(detached.body.labelIds, []);

    const dateStart = new Date('2026-11-30T17:00:00.000Z');
    const dateEnd = new Date('2026-12-01T16:59:59.999Z');
    const sample = { projectId: project, title: 'Report [alpha].*', assigneeIds: ['alice'], labelIds: [label.id], version: 1 };
    await work.collection('tasks').insertMany([
      { ...sample, _id: 'filter-start', status: 'completed', dueDate: dateStart },
      { ...sample, _id: 'filter-end', dueDate: dateEnd },
      { ...sample, _id: 'filter-expired', dueDate: new Date(dateStart.getTime() - 1) },
      { ...sample, _id: 'filter-deleted', dueDate: dateEnd, deletedAt: new Date() },
      { ...sample, _id: 'filter-undated' },
      { ...sample, _id: 'filter-other', projectId: otherProject, dueDate: dateEnd },
    ]);
    const combined = `/tasks?q=${encodeURIComponent('[ALPHA].*')}&assigneeId=bob&assigneeId=alice&labelId=${label.id}&status=TODO&status=DONE&dueFrom=2026-12-01&dueTo=2026-12-01`;
    const results = (await api('GET', combined, { user: 'viewer', status: 200 })).body;
    assert.deepEqual(results.items.map((item) => item.id).sort(), ['filter-end', 'filter-start', task.id].sort());
    assert.equal(results.meta.total, 3);
    const page = (await api('GET', `${combined}&limit=1&page=2`, { status: 200 })).body;
    assert.equal(page.items[0].id, results.items[1].id);
    assert.equal(page.meta.total, 3);
    const byCode = (await api('GET', `/tasks?q=${task.code.toLowerCase()}`, { status: 200 })).body;
    assert.equal(byCode.items[0].id, task.id);
    const dueOnly = (await api('GET', '/tasks?dueTo=2026-12-01&status=DONE', { status: 200 })).body;
    assert.ok(dueOnly.items.some((item) => item.id === 'filter-start'));
    await api('GET', '/tasks?dueFrom=2026-12-02&dueTo=2026-12-01', { status: 400 });
    await api('GET', '/tasks?status=UNKNOWN', { status: 400 });
    await api('GET', combined, { user: 'outsider', status: 403 });
    const noMatches = (await api('GET', '/tasks?q=unknown-unique-title', { status: 200 })).body;
    assert.equal(noMatches.meta.total, 0);
    assert.deepEqual(noMatches.items, []);

    const bulkTasks = Array.from({ length: 120 }, (_, index) => ({
      _id: `label-bulk-${index}`, projectId: project, labelIds: [label.id],
    }));
    await work.collection('tasks').insertMany(bulkTasks);
    const deletePath = `/labels/${label.id}`;
    await work.command({ collMod: 'task_history', validator: { $nor: [{ action: 'LABEL_REMOVED' }] } });
    await api('DELETE', deletePath, { status: 500 });
    assert.ok(await work.collection('project_labels').findOne({ _id: new ObjectId(label.id) }));
    assert.deepEqual((await detail(task.id)).labelIds, [keep.id, label.id]);
    await work.command({ collMod: 'task_history', validator: {} });

    const raceTask = await create('Assign label during deletion');
    const [deleted, updated] = await Promise.all([
      api('DELETE', deletePath, { status: 204 }),
      api('PUT', `/tasks/${raceTask.id}/labels`, { body: { version: 1, labelIds: [label.id] } }),
    ]);
    assert.equal(deleted.status, 204);
    assert.ok([200, 404].includes(updated.status));
    assert.deepEqual((await detail(raceTask.id)).labelIds, []);
    assert.deepEqual((await detail(task.id)).labelIds, [keep.id]);
    assert.equal((await detail(task.id)).version, 3);
    assert.equal((await api('GET', combined, { status: 200 })).body.meta.total, 0);
    assert.equal(await work.collection('tasks').countDocuments({
      _id: { $in: bulkTasks.map((item) => item._id) }, labelIds: [], version: 2,
    }), bulkTasks.length);
    assert.equal(await work.collection('task_history').countDocuments({
      taskId: { $in: bulkTasks.map((item) => item._id) }, action: 'LABEL_REMOVED',
    }), bulkTasks.length);
  });

  await t.test('comments trust the session, respect authorship, and are hidden on deleted tasks', async () => {
    const task = await create('Comments acceptance', { user: 'bob' });
    const path = `/tasks/${task.id}/comments`;
    await api('POST', path, { user: 'viewer', body: { content: 'Denied' }, status: 403 });
    await api('POST', path, { user: 'alice', body: { content: 'Denied', authorId: 'bob' }, status: 400 });
    const comment = (await api('POST', path, {
      user: 'alice', headers: { 'x-user-id': 'bob' }, body: { content: '  Alice comment  ' }, status: 201,
    })).body;
    assert.equal(comment.authorId, 'alice');
    assert.equal(comment.content, 'Alice comment');
    const itemPath = `${path}/${comment.id}`;
    await api('PATCH', itemPath, { user: 'owner', body: { content: 'Denied', version: 1 }, status: 403 });
    await api('DELETE', `${itemPath}?version=1`, { user: 'bob', status: 403 });
    const edited = await api('PATCH', itemPath, { user: 'alice', body: { content: 'Edited', version: 1 }, status: 200 });
    assert.equal(edited.body.version, 2);
    const stale = await api('DELETE', `${itemPath}?version=1`, { user: 'alice', status: 409 });
    assert.equal(stale.body.code, 'COMMENT_VERSION_CONFLICT');
    assert.equal(stale.body.currentVersion, 2);
    const second = (await api('POST', path, { user: 'bob', body: { content: 'Newer' }, status: 201 })).body;
    const listing = (await api('GET', `${path}?limit=1`, { user: 'viewer', status: 200 })).body;
    assert.equal(listing.items[0].id, second.id);
    assert.equal(listing.meta.total, 2);
    await api('DELETE', `${itemPath}?version=2`, { user: 'alice', status: 204 });
    const tombstone = await work.collection('task_comments').findOne({ _id: new ObjectId(comment.id) });
    assert.equal(tombstone.deletedBy, 'alice');
    assert.deepEqual((await api('GET', path, { status: 200 })).body.items.map((item) => item.id), [second.id]);
    assert.equal((await detail(task.id)).version, 1);
    await remove(task.id, 1, { status: 204 });
    await api('GET', path, { status: 404 });
    await api('POST', path, { user: 'bob', body: { content: 'Deleted task' }, status: 404 });
  });

  await t.test('checklist, labels, and comments persist after Board restarts', async () => {
    const task = await create('Restart acceptance');
    const path = `/tasks/${task.id}`;
    const checklist = await api('POST', `${path}/checklist`, {
      body: { title: 'Persisted checklist item', version: 1 }, status: 201,
    });
    const label = await api('POST', '/labels', { body: { name: 'Restart label' }, status: 201 });
    await api('PUT', `${path}/labels`, { body: { labelIds: [label.body.id], version: 2 }, status: 200 });
    const comment = await api('POST', `${path}/comments`, { body: { content: 'Persisted comment' }, status: 201 });

    const boardPort = Number(new URL(process.env.BOARD_SERVICE_URL).port);
    await boardApp.close();
    apps.splice(apps.indexOf(boardApp), 1);
    await start(NestFactory, boardModule, setupBoard, boardPort);
    boardApp = apps.at(-1);

    const persisted = (await api('GET', `${path}/checklist`, { status: 200 })).body;
    assert.equal(persisted.items[0].id, checklist.body.items[0].id);
    assert.equal(persisted.version, 3);
    assert.deepEqual((await detail(task.id)).labelIds, [label.body.id]);
    const comments = (await api('GET', `${path}/comments`, { status: 200 })).body;
    assert.equal(comments.items[0].id, comment.body.id);
  });

  await t.test('Kanban columns, placement, and Work views share authorized tasks', async () => {
    const kanbanProject = new ObjectId();
    const workspaceId = new ObjectId();
    const offWorkspace = 'kanban-off-workspace';
    const noMembership = 'kanban-no-membership';
    const deletedProject = 'kanban-deleted-project';
    const projectId = kanbanProject.toHexString();
    const col = (board, group) => board.columns.find((column) => column.statusGroup === group);
    const inProject = (method, path, options) => api(method, path, { projectId, ...options });
    const getBoard = async (path = '/kanban') => (await inProject('GET', path, { user: 'viewer', status: 200 })).body;
    const place = (id, version, targetColumnId, beforeTaskId, options = {}) =>
      inProject('PATCH', `/tasks/${id}/placement`, { body: { version, targetColumnId, beforeTaskId }, ...options });
    const tasks = work.collection('tasks');
    await workspace.collection('projects').insertMany([
      { _id: kanbanProject, workspaceId, status: 'ACTIVE' },
      { _id: offWorkspace, workspaceId: 'somewhere-else', status: 'ACTIVE' },
      { _id: noMembership, workspaceId, status: 'ACTIVE' },
      { _id: deletedProject, workspaceId, status: 'ACTIVE', deletedAt: new Date() },
    ]);
    await workspace.collection('project_members').insertMany([
      ...[['owner', 'OWNER'], ['alice', 'MEMBER'], ['bob', 'MEMBER'], ['viewer', 'VIEWER']]
        .map(([userId, role]) => ({ projectId, userId, role })),
      { projectId: offWorkspace, userId: 'alice', role: 'MEMBER' },
      { projectId: noMembership, userId: 'alice', role: 'MEMBER', deletedAt: new Date() },
      { projectId: deletedProject, userId: 'alice', role: 'MEMBER' },
    ]);
    const due = new Date('2026-11-30T18:00:00Z');
    const legacyId = new ObjectId();
    const seeds = [
      { _id: legacyId, code: 'KAN-01', status: 'BACKLOG', assigneeIds: ['bob', 'alice'], priority: 'HIGH', dueDate: due },
      { _id: 'kan-target', code: 'KAN-02', status: 'TODO', assigneeId: 'alice', priority: 'LOW', dueDate: due },
      { _id: 'kan-no-due', code: 'KAN-03', status: 'completed', assigneeId: 'alice', priority: 'URGENT' },
      { _id: 'kan-predecessor', code: 'KAN-04', status: 'TODO', dueDate: due },
      { _id: 'kan-blocked', code: 'KAN-05', status: 'TODO', assigneeId: 'alice', dueDate: due, dependsOnTaskIds: ['kan-predecessor'] },
      { _id: 'kan-deleted', code: 'KAN-06', status: 'TODO', assigneeId: 'alice', deletedAt: new Date() },
      { _id: 'kan-unmapped', code: 'KAN-07', status: 'CHECK_LEGACY' },
    ];
    await tasks.insertMany([
      ...seeds.map((seed) => ({ title: seed.code, projectId: kanbanProject, version: 1, ...seed })),
      ...[offWorkspace, noMembership, deletedProject].map((pid) => ({ _id: pid, projectId: pid, assigneeId: 'alice' })),
    ]);

    await inProject('GET', '/kanban', { user: 'outsider', status: 403 });
    const initial = await getBoard('/kanban?cardsPerColumn=1');
    const todo = col(initial, 'TODO');
    const progress = col(initial, 'IN_PROGRESS');
    const review = col(initial, 'REVIEW');
    const done = col(initial, 'DONE');
    assert.equal(initial.unmappedTaskCount, 1);
    assert.equal(todo.taskCount, 4);
    assert.equal(todo.cards[0].id, legacyId.toHexString());
    assert.equal(todo.cards[0].status, 'TODO');
    assert.equal(done.cards[0].status, 'DONE');
    assert.equal(await work.collection('project_kanban').countDocuments({ _id: projectId }), 0);
    const next = await inProject('GET', `/kanban/columns/${todo.id}/tasks?limit=1&cursor=${todo.nextCursor}`, { status: 200 });
    assert.equal(next.body.cards[0].id, 'kan-target');
    await inProject('GET', `/kanban/columns/${progress.id}/tasks?cursor=${todo.nextCursor}`, { status: 400 });

    const path = '/kanban/columns';
    const add = (name, statusGroup, boardVersion, options = {}) =>
      inProject('POST', path, { body: { name, statusGroup, boardVersion }, ...options });
    const rename = (id, name, boardVersion, options = {}) =>
      inProject('PATCH', `${path}/${id}`, { body: { name, boardVersion }, ...options });
    const deleteColumn = (id, boardVersion, status) =>
      inProject('DELETE', `${path}/${id}?boardVersion=${boardVersion}`, { status });
    await add('Backlog', 'TODO', 1, { user: 'alice', status: 403 });
    await add('Backlog', 'TODO', 1, { user: 'viewer', status: 403 });
    const duplicate = await add('  to DO  ', 'TODO', 1, { status: 409 });
    assert.equal(duplicate.body.code, 'KANBAN_COLUMN_NAME_CONFLICT');
    const backlog = (await add('Backlog', 'TODO', 1, { status: 201 })).body.column;
    const finalReview = (await add('Final Review', 'REVIEW', 2, { status: 201 })).body.column;
    const approved = (await add('Approved', 'DONE', 3, { status: 201 })).body.column;
    const stale = await rename(review.id, 'Approval Queue', 2, { status: 409 });
    assert.equal(stale.body.currentVersion, 4);
    const renamed = await rename(review.id, '  Approval Queue  ', 4, { status: 200 });
    assert.equal(renamed.body.column.name, 'Approval Queue');
    assert.equal(renamed.body.column.statusGroup, 'REVIEW');
    const order = [backlog.id, todo.id, progress.id, review.id, finalReview.id, done.id, approved.id];
    await inProject('PUT', `${path}/order`, { body: { boardVersion: 5, columnIds: order.slice(1) }, status: 400 });
    const reordered = await inProject('PUT', `${path}/order`, { body: { boardVersion: 5, columnIds: order }, status: 200 });
    assert.deepEqual(reordered.body.columns.map(({ id }) => id), order);
    const afterReorder = await getBoard();
    assert.equal(afterReorder.columns[0].taskCount, 0);
    assert.equal(afterReorder.columns[1].taskCount, 4);
    assert.equal((await deleteColumn(todo.id, 6, 409)).body.code, 'COLUMN_NOT_EMPTY');
    assert.equal((await deleteColumn(progress.id, 6, 409)).body.code, 'LAST_COLUMN_IN_GROUP');

    await place('kan-target', 1, progress.id, null, { user: 'viewer', status: 403 });
    await place('kan-target', 1, progress.id, null, { user: 'bob', status: 403 });
    await place('kan-target', 1, 'invalid-column', null, { status: 404 });
    await place('other-task', 1, progress.id, null, { status: 404 });
    const invalidAnchor = await place('kan-target', 1, backlog.id, 'other-task', { status: 409 });
    assert.equal(invalidAnchor.body.code, 'KANBAN_ANCHOR_CONFLICT');
    for (const id of [progress.id, review.id, done.id]) {
      const blocked = await place('kan-blocked', 1, id, null, { user: 'alice', status: 409 });
      assert.equal(blocked.body.code, 'TASK_DEPENDENCIES_UNMET');
      assert.deepEqual(blocked.body.blockedByTaskIds, ['kan-predecessor']);
    }
    const noOp = await place('kan-target', 1, todo.id, 'kan-predecessor', { user: 'alice', status: 200 });
    assert.equal(noOp.body.version, 1);
    const moved = await place('kan-target', 1, progress.id, null, { user: 'alice', status: 200 });
    assert.equal(moved.body.status, 'IN_PROGRESS');
    assert.equal(moved.body.columnId, progress.id);
    assert.equal(moved.body.version, 2);
    assert.equal((await place('kan-target', 2, review.id, null, { user: 'alice', status: 409 })).body.code,
      'TASK_RESULT_SUBMISSION_REQUIRED');
    const submitPath = '/tasks/kan-target/results';
    await inProject('POST', submitPath, {
      user: 'alice', body: { summary: 'Implementation finished', placement: { version: 1, targetColumnId: finalReview.id, beforeTaskId: null } },
      status: 409,
    });
    const submitted = (await inProject('POST', submitPath, {
      user: 'alice', body: { summary: 'Implementation finished', placement: { version: 2, targetColumnId: finalReview.id, beforeTaskId: null } },
      status: 201,
    })).body;
    assert.equal(submitted.task.columnId, finalReview.id);
    assert.equal(submitted.task.version, 3);
    assert.equal((await place('kan-target', 3, approved.id, null, { status: 409 })).body.code, 'TASK_RESULT_REVIEW_REQUIRED');
    const reviewPath = `${submitPath}/${submitted.id}/reviews`;
    const invalidReview = await inProject('POST', reviewPath, {
      body: { decision: 'APPROVED', placement: { version: 3, targetColumnId: review.id, beforeTaskId: null } }, status: 409,
    });
    assert.equal(invalidReview.body.code, 'KANBAN_COLUMN_STATUS_CONFLICT');
    const reviewed = (await inProject('POST', reviewPath, {
      body: { decision: 'APPROVED', placement: { version: 3, targetColumnId: approved.id, beforeTaskId: null } }, status: 200,
    })).body;
    assert.equal(reviewed.task.status, 'DONE');
    assert.equal(reviewed.task.columnId, approved.id);
    assert.equal((await place('kan-target', 4, progress.id, null, { status: 409 })).body.code, 'TASK_REOPEN_REQUIRED');
    const reopened = (await inProject('POST', '/tasks/kan-target/reopen', {
      body: { version: 4, reason: 'Follow-up review', placement: { targetColumnId: progress.id, beforeTaskId: null } }, status: 200,
    })).body;
    assert.equal(reopened.columnId, progress.id);
    assert.equal(reopened.version, 5);
    const history = (await inProject('GET', '/tasks/kan-target/history', { status: 200 })).body.items;
    assert.deepEqual(history.map(({ action }) => action), ['REOPENED', 'RESULT_APPROVED', 'RESULT_SUBMITTED', 'KANBAN_MOVED']);
    assert.equal(history[0].changes.columnId.after, progress.id);

    const beforeList = await tasks.findOne({ _id: legacyId });
    const byDue = (await inProject('GET', '/tasks?view=list&sortBy=dueDate&sortDir=desc&groupBy=dueDate', { status: 200 })).body;
    assert.deepEqual(byDue.groups, [
      { key: '2026-12-01', hasDueDate: true, offset: 0, count: 4 },
      { key: null, hasDueDate: false, offset: 4, count: 2 },
    ]);
    assert.equal(byDue.items.find(({ id }) => id === 'kan-target').columnId, progress.id);
    const byPriority = (await inProject('GET', '/tasks?view=list&sortBy=priority&sortDir=desc', { status: 200 })).body;
    assert.equal(byPriority.items[0].id, legacyId.toHexString());
    assert.equal(byPriority.items[4].id, 'kan-no-due');
    for (const groupBy of ['priority', 'status', 'assignee']) {
      const group = (await inProject('GET', `/tasks?view=list&groupBy=${groupBy}&sortBy=dueDate&page=2&limit=3`, { status: 200 })).body;
      assert.equal(group.meta.total, 6);
      assert.equal(group.groups.reduce((sum, item) => sum + item.count, 0), 3);
      assert.equal(group.groups[0].offset, 0);
      assert.ok(group.groups.slice(1).every(({ hasDueDate }) => !hasDueDate));
      if (groupBy === 'status') assert.ok(group.groups.some(({ key }) => key === 'DONE'));
    }
    assert.deepEqual(await tasks.findOne({ _id: legacyId }), beforeList);
    const cal = (await inProject('GET', '/task-calendar?from=2026-12-01&to=2026-12-01', { status: 200 })).body;
    assert.equal(cal.items.find(({ id }) => id === 'kan-target').columnId, progress.id);
    const myPath = `/api/work/my-tasks?workspaceId=${workspaceId}`;
    const mine = (await api('GET', myPath, { user: 'alice', headers: { 'x-user-id': 'owner' }, status: 200 })).body;
    assert.deepEqual(mine.items.map(({ id }) => id), [legacyId.toHexString(), 'kan-target', 'kan-blocked', 'kan-no-due']);
    assert.equal(mine.items[1].columnId, progress.id);
    assert.equal((await api('GET', myPath, { user: 'outsider', status: 200 })).body.meta.total, 0);

    await place(legacyId.toHexString(), 1, backlog.id, null, { status: 200 });
    await place('kan-predecessor', 1, backlog.id, legacyId.toHexString(), { status: 200 });
    await place('kan-blocked', 1, backlog.id, legacyId.toHexString(), { status: 200 });
    assert.deepEqual((await getBoard()).columns[0].cards.map(({ id }) => id),
      ['kan-predecessor', 'kan-blocked', legacyId.toHexString()]);
    await deleteColumn(todo.id, 6, 204);
    const race = await Promise.all([
      place('kan-blocked', 2, backlog.id, 'kan-predecessor'),
      place('kan-blocked', 2, backlog.id, null),
    ]);
    assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(race.find(({ status }) => status === 409).body.code, 'TASK_VERSION_CONFLICT');

    const packed = ['kan-predecessor', 'kan-blocked', legacyId];
    await tasks.bulkWrite(packed.map((_id, index) => ({
      updateOne: { filter: { _id }, update: { $set: { position: index + 10 } } },
    })));
    const packedVersions = (await getBoard()).columns[0].cards.map(({ version }) => version);
    await work.command({ collMod: 'task_history', validator: { $nor: [{ action: 'KANBAN_MOVED' }] } });
    await place(legacyId.toHexString(), 2, backlog.id, 'kan-blocked', { status: 500 });
    assert.deepEqual((await getBoard()).columns[0].cards.map(({ position }) => position), [10, 11, 12]);
    await work.command({ collMod: 'task_history', validator: {} });
    await place(legacyId.toHexString(), 2, backlog.id, 'kan-blocked', { status: 200 });
    const spaced = (await getBoard()).columns[0].cards;
    assert.deepEqual(spaced.map(({ id }) => id), ['kan-predecessor', legacyId.toHexString(), 'kan-blocked']);
    assert.deepEqual(spaced.map(({ version }) => version), [packedVersions[0], 3, packedVersions[1]]);
    assert.ok(spaced[1].position > spaced[0].position && spaced[1].position < spaced[2].position);

    const parked = await add('Parked', 'TODO', 7, { status: 201 });
    const [deletion, drag] = await Promise.all([
      inProject('DELETE', `${path}/${parked.body.column.id}?boardVersion=8`),
      place('kan-target', 5, parked.body.column.id, null),
    ]);
    assert.ok((deletion.status === 204 && drag.status === 404) ||
      (deletion.body?.code === 'COLUMN_NOT_EMPTY' && drag.status === 200));
    await workspace.collection('projects').updateOne({ _id: kanbanProject }, { $set: { status: 'CLOSED' } });
    const closed = await getBoard();
    assert.equal((await place('kan-target', drag.status === 200 ? 6 : 5, backlog.id, null, { status: 409 })).body.code,
      'PROJECT_NOT_ACTIVE');
    assert.equal((await rename(review.id, 'Revised name', closed.boardVersion, { status: 409 })).body.code,
      'PROJECT_NOT_ACTIVE');
  });

  await t.test('My Tasks and Timeline use current permissions and stored task dates', async (t) => {
    const workspaceId = new ObjectId();
    const currentProject = new ObjectId();
    const user = new ObjectId();
    const userId = user.toHexString();
    const projectId = currentProject.toHexString();
    const closedProject = 'views-closed-project';
    const deletedProject = 'views-deleted-project';
    const orphanedProject = 'views-missing-project';
    const leapDay = new Date('2000-02-28T17:00:00Z');
    const leapDayEnd = new Date('2000-02-29T16:59:59.999Z');
    const marchDue = new Date('2000-03-01T16:59:59.999Z');
    const future = new Date('2099-02-20T17:00:00Z');
    const deletedAt = new Date();
    const prerequisite = new ObjectId();
    const projects = workspace.collection('projects');
    const members = workspace.collection('project_members');
    const tasks = work.collection('tasks');

    await projects.insertMany([
      { _id: currentProject, workspaceId, status: 'ACTIVE', startDate: future, dueDate: future },
      { _id: closedProject, workspaceId: 'views-other-workspace', status: 'CLOSED' },
      { _id: deletedProject, workspaceId, status: 'ACTIVE', deletedAt },
    ]);
    await members.insertMany([
      { projectId, userId: user, role: 'MEMBER' },
      { projectId: currentProject, userId: 'viewer', role: 'VIEWER' },
      ...[closedProject, deletedProject, orphanedProject].map((id) => ({ projectId: id, userId, role: 'MEMBER' })),
    ]);
    const seeds = [
      { _id: 'views-cross', title: 'Ship [UI]', status: 'TODO', assigneeId: user,
        priority: 'HIGH', labelIds: ['views-label'], startDate: new Date('2000-02-26T17:00:00Z'),
        dueDate: marchDue, dependsOnTaskIds: [prerequisite, prerequisite.toHexString(),
          'views-closed-task', 'views-deleted-task', 'views-missing-task'] },
      { _id: 'views-review', title: 'Ship [UI] review', status: 'in_review', assigneeIds: [userId],
        labelIds: ['views-label'], startDate: leapDay, dueDate: marchDue },
      { _id: 'views-done', status: 'DONE', assigneeId: userId, startDate: leapDay, dueDate: marchDue },
      { _id: 'views-completed', status: 'COMPLETED', assigneeId: userId, startDate: leapDay, dueDate: leapDayEnd },
      { _id: 'views-future', status: 'LEGACY', assigneeId: userId, assigneeIds: [user],
        startDate: future, dueDate: future },
      { _id: 'views-no-start', assigneeId: userId, dueDate: leapDayEnd },
      { _id: 'views-no-due', assigneeId: userId, startDate: leapDay, dueDate: null },
      { _id: 'views-bad-type', assigneeIds: [userId], startDate: leapDay, dueDate: '2000-02-29' },
      { _id: 'views-no-dates', assigneeId: 'another-user' },
      { _id: 'views-reversed', startDate: future, dueDate: marchDue },
      { _id: prerequisite, status: 'DONE', startDate: new Date('2000-02-22T17:00:00Z'),
        dueDate: new Date('2000-02-26T16:59:59.999Z') },
      { _id: 'views-next-week', startDate: new Date('2000-03-05T17:00:00Z'),
        dueDate: new Date('2000-03-06T16:59:59.999Z') },
      { _id: 'views-deleted-task', assigneeId: userId, startDate: leapDay, dueDate: marchDue, deletedAt },
    ];
    await tasks.insertMany([
      ...seeds.map((seed, index) => ({
        code: `VIEW-${String(index + 1).padStart(2, '0')}`,
        projectId: index === 1 ? projectId : currentProject,
        ...seed,
      })),
      { _id: 'views-closed-task', projectId: closedProject, assigneeId: userId },
      { _id: 'views-private-task', projectId: deletedProject, assigneeId: userId },
      { _id: 'views-orphaned-task', projectId: orphanedProject, assigneeId: userId },
    ]);

    const get = async (path, options = {}) =>
      (await api('GET', path, { user: userId, projectId, status: 200, ...options })).body;
    const ids = ({ items }) => items.map(({ id }) => id);
    const globalPath = '/api/work/my-tasks';
    const projectPath = '/my-tasks';
    const timelinePath = '/timeline?view=week&anchor=2000-02-29';

    await t.test('filters, stats, due ordering and all three My Tasks scopes', async () => {
      const main = await get(projectPath);
      const ascending = ['views-completed', 'views-no-start', 'views-cross', 'views-review',
        'views-done', 'views-future', 'views-no-due', 'views-bad-type'];
      assert.deepEqual(ids(main), ascending);
      assert.deepEqual(main.stats.tasksByStatus, { todo: 5, inProgress: 0, review: 1, done: 2 });
      assert.equal(main.stats.totalTasks, 8);
      assert.equal(main.stats.overdueTasks, 3);
      assert.equal(main.stats.completionRate, 25);
      assert.ok(!Number.isNaN(Date.parse(main.stats.generatedAt)));
      const findTask = (id) => main.items.find((task) => task.id === id);
      assert.equal(findTask('views-done').isOverdue, false);
      assert.equal(findTask('views-completed').status, 'DONE');
      assert.equal(findTask('views-completed').isOverdue, false);
      assert.equal(findTask('views-no-start').isOverdue, true);
      assert.equal(findTask('views-future').status, 'TODO');
      assert.equal(findTask('views-future').isOverdue, false);
      assert.equal(findTask('views-bad-type').dueDate, null);

      const across = await get(globalPath, { headers: { 'x-user-id': 'owner' } });
      assert.deepEqual(new Set(ids(across)), new Set([...ascending, 'views-closed-task']));
      assert.equal(across.stats.totalTasks, 9);
      assert.deepEqual(ids(await get(`${globalPath}?workspaceId=${workspaceId}`)), ascending);
      assert.deepEqual(ids(await get(projectPath, { projectId: closedProject })), ['views-closed-task']);
      const empty = await get(globalPath, { user: 'views-no-projects' });
      assert.deepEqual(ids(empty), []);
      assert.equal(empty.stats.totalTasks, 0);
      assert.equal(empty.stats.completionRate, 0);

      const filtered = await get(`${projectPath}?q=ship%20%5BUI%5D&status=TODO&status=REVIEW` +
        '&priority=LOW&priority=MEDIUM&labelId=unused&labelId=views-label' +
        '&dueFrom=2000-03-01&dueTo=2000-03-01&overdue=true');
      assert.deepEqual(ids(filtered), ['views-review']);
      assert.equal(filtered.meta.total, 1);
      assert.deepEqual(filtered.stats.tasksByStatus, main.stats.tasksByStatus);
      assert.equal(filtered.stats.overdueTasks, main.stats.overdueTasks);
      const notOverdue = await get(`${projectPath}?overdue=false`);
      assert.deepEqual(ids(notOverdue), ['views-completed', 'views-done', 'views-future', 'views-no-due', 'views-bad-type']);
      const descending = ['views-future', 'views-cross', 'views-review', 'views-done',
        'views-completed', 'views-no-start', 'views-no-due', 'views-bad-type'];
      for (const [direction, expected] of [['asc', ascending], ['desc', descending]]) {
        const collected = [];
        for (let page = 1; page <= 4; page++) {
          const result = await get(`${projectPath}?sortDir=${direction}&page=${page}&limit=2`);
          collected.push(...ids(result));
          assert.deepEqual(result.meta, { total: 8, page, limit: 2, totalPages: 4 });
        }
        assert.deepEqual(collected, expected);
      }
      await get(`${globalPath}?dueFrom=2000-02-30`, { user: 'views-no-projects', status: 400 });
      await get(`${projectPath}?dueFrom=2000-03-01&dueTo=2000-02-29`, { status: 400 });
      await get(`${projectPath}?assigneeId=another-user`, { status: 400 });
      await get(globalPath, { headers: { Authorization: '' }, status: 401 });
    });

    await t.test('Timeline range boundaries, independent pages and valid prerequisites', async () => {
      const week = await get(timelinePath, { user: 'viewer' });
      assert.deepEqual(week.range, { from: '2000-02-28', to: '2000-03-05', timeZone: 'Asia/Ho_Chi_Minh' });
      assert.deepEqual(ids(week.scheduled), ['views-cross', 'views-completed', 'views-review', 'views-done']);
      const cross = week.scheduled.items[0];
      assert.equal(cross.startDate, '2000-02-27');
      assert.equal(cross.dueDate, '2000-03-01');
      assert.deepEqual(cross.scheduleIssues, []);
      assert.deepEqual(cross.dependsOnTaskIds, [prerequisite.toHexString()]);
      const backlog = week.unscheduled.items.map(({ id, startDate, dueDate, scheduleIssues }) =>
        [id, startDate, dueDate, scheduleIssues]);
      assert.deepEqual(backlog, [
        ['views-no-start', null, '2000-02-29', ['MISSING_START_DATE']],
        ['views-no-due', '2000-02-29', null, ['MISSING_DUE_DATE']],
        ['views-bad-type', '2000-02-29', null, ['MISSING_DUE_DATE']],
        ['views-no-dates', null, null, ['MISSING_START_DATE', 'MISSING_DUE_DATE']],
        ['views-reversed', '2099-02-21', '2000-03-01', ['INVALID_DATE_ORDER']],
      ]);
      const month = await get('/timeline?view=month&anchor=2000-02-29&page=2&limit=2&unscheduledPage=3&unscheduledLimit=2');
      assert.deepEqual(month.range, { ...week.range, from: '2000-02-01', to: '2000-02-29' });
      assert.deepEqual(ids(month.scheduled), ['views-completed', 'views-review']);
      assert.deepEqual(month.scheduled.meta, { total: 5, page: 2, limit: 2, totalPages: 3 });
      assert.deepEqual(ids(month.unscheduled), ['views-reversed']);
      assert.deepEqual(month.unscheduled.meta, { total: 5, page: 3, limit: 2, totalPages: 3 });
      const day = await get('/timeline?from=2000-03-06&to=2000-03-06');
      assert.deepEqual(ids(day.scheduled), ['views-next-week']);
      assert.deepEqual(ids(day.unscheduled), ids(week.unscheduled));
      const oldCalendar = await get('/task-calendar?from=2000-02-29&to=2000-02-29');
      assert.equal(oldCalendar.items.find(({ id }) => id === 'views-no-start').startDate, '2000-02-29');
      await projects.updateOne({ _id: currentProject }, { $set: { startDate: leapDay, dueDate: marchDue } });
      assert.deepEqual(await get(timelinePath), week);
      for (const suffix of ['view=week', 'anchor=2000-02-29', 'from=2000-02-29', 'view=year&anchor=2000-02-29',
        'view=week&anchor=2000-02-30', 'from=2000-03-01&to=2000-02-29',
        'view=week&anchor=2000-02-29&from=2000-02-01&to=2000-02-29', 'view=week&anchor=2000-02-29&unscheduledLimit=101']) {
        await get(`/timeline?${suffix}`, { status: 400 });
      }
    });

    for (const path of [projectPath, timelinePath]) {
      await get(path, { user: 'outsider', status: 403 });
      await get(path, { projectId: deletedProject, status: 403 });
      await get(path, { projectId: orphanedProject, status: 403 });
    }
    await members.updateOne({ projectId, userId: user }, { $set: { deletedAt } });
    assert.deepEqual(ids(await get(globalPath)), ['views-closed-task']);
    await get(projectPath, { status: 403 });
    await get(timelinePath, { status: 403 });
  });

  await t.test('project alerts, activity and workload are scoped to the current membership', async () => {
    const insightsId = new ObjectId();
    const projectId = insightsId.toHexString();
    const legacyMemberId = 'aabbccddeeff001122334455';
    const members = workspace.collection('project_members');
    const projects = workspace.collection('projects');
    await projects.insertOne({ _id: insightsId, status: 'ACTIVE' });
    await members.insertMany([
      { projectId: insightsId, userId: 'owner', role: 'OWNER' },
      { projectId, userId: 'alice', role: 'MEMBER' },
      { projectId, userId: 'bob', role: 'MEMBER' },
      { projectId, userId: 'viewer', role: 'VIEWER' },
      { projectId, userId: new ObjectId(legacyMemberId), role: 'MEMBER' },
      { projectId, userId: 'departed', role: 'MEMBER', deletedAt: new Date() },
    ]);
    const progress = (path, user, status = 200) => api('GET', path, { projectId, user, status });
    const past = new Date(Date.now() - 3_600_000);
    const soon = new Date(Date.now() + 3_600_000);
    const soonAfterWindow = new Date(Date.now() + 7 * 86_400_000);
    const localObjectId = new ObjectId();
    await work.collection('tasks').insertMany([
      { _id: 'insights-overdue', projectId: insightsId, title: 'Overdue', status: 'IN_REVIEW',
        dueDate: past, assigneeId: 'alice', assigneeIds: ['alice', 'bob'],
        dependsOnTaskIds: [localObjectId.toHexString().toUpperCase(), 'other-task'] },
      { _id: localObjectId, projectId, status: 'TODO', dueDate: soon, assigneeId: 'bob' },
      { _id: 'insights-later', projectId, status: 'TODO', dueDate: soonAfterWindow,
        assigneeId: 'departed', assigneeIds: [legacyMemberId.toUpperCase()] },
      { _id: 'insights-late', projectId, status: 'COMPLETED', dueDate: past, completedAt: soon,
        completedByUserId: 'alice', assigneeId: 'alice', requirementIds: ['req-by-task'] },
      { _id: 'insights-on-time', projectId, status: 'DONE', dueDate: past, completedAt: past },
      { _id: 'insights-missing-date', projectId, status: 'COMPLETED', dueDate: past },
      { _id: 'insights-undated', projectId, status: 'TODO' },
      { _id: 'insights-deleted', projectId, status: 'TODO', dueDate: past, deletedAt: past },
    ]);
    await work.collection('requirements').insertMany([
      { _id: 'req-orphan', projectId, title: 'Missing task' },
      { _id: 'req-foreign', projectId, taskId: 'other-task' },
      { _id: 'req-deleted-task', projectId, taskIds: ['insights-deleted'] },
      { _id: 'req-direct', projectId, taskIds: [localObjectId] },
      { _id: 'req-by-task', projectId },
      { _id: 'req-evidence', projectId },
      { _id: 'req-deleted', projectId, deletedAt: past },
      { _id: 'req-other', projectId: otherProject },
    ]);
    await work.collection('requirement_evidence_links').insertOne({
      projectId, requirementId: 'req-evidence', taskId: 'insights-late', evidenceId: 'insights-evidence',
    });

    const ownerAlerts = (await progress('/alerts?limit=2')).body;
    assert.deepEqual(ownerAlerts.counts, {
      OVERDUE: 1, DUE_SOON: 1, COMPLETED_LATE: 1, BLOCKED: 1, REQUIREMENT_WITHOUT_TASK: 3,
    });
    assert.deepEqual(ownerAlerts.items.map(({ type }) => type), ['OVERDUE', 'DUE_SOON']);
    assert.deepEqual(ownerAlerts.meta, { page: 1, limit: 2, total: 7, totalPages: 4 });
    const next = (await progress('/alerts?limit=2&page=2')).body.items;
    assert.equal(next[0].taskId, 'insights-late');
    assert.deepEqual(next[1].blockedByTaskIds, [localObjectId.toHexString()]);
    assert.equal(next[1].unresolvedDependencyCount, 1);
    const requirements = (await progress('/alerts?type=REQUIREMENT_WITHOUT_TASK')).body;
    assert.deepEqual(requirements.items.map(({ requirementId }) => requirementId), [
      'req-deleted-task', 'req-foreign', 'req-orphan',
    ]);
    const shared = (await progress('/alerts', 'viewer')).body;
    assert.equal(shared.meta.total, 4);
    assert.equal(Object.hasOwn(shared.counts, 'REQUIREMENT_WITHOUT_TASK'), false);
    await progress('/alerts?type=REQUIREMENT_WITHOUT_TASK', 'alice', 403);
    await progress('/alerts?type=UNKNOWN', 'owner', 400);
    await progress('/alerts?dueSoonDays=31', 'owner', 400);
    await progress('/alerts', 'outsider', 403);

    const team = (await progress('/progress')).body;
    assert.equal(team.unassignedTaskCount, 3);
    assert.deepEqual(team.members.map(({ userId, totalTasks, done, overdueTasks }) =>
      [userId, totalTasks, done, overdueTasks]), [
      [legacyMemberId, 1, 0, 0], ['alice', 2, 1, 1], ['bob', 2, 0, 1], ['owner', 0, 0, 0], ['viewer', 0, 0, 0],
    ]);
    const personal = (await progress('/progress/me', 'alice')).body.member;
    assert.deepEqual(personal, {
      userId: 'alice', totalTasks: 2, todo: 0, inProgress: 0, review: 1, done: 1,
      openTasks: 1, overdueTasks: 1, completionRate: 50,
    });
    assert.equal((await progress('/my-tasks', 'alice')).body.stats.completionRate, personal.completionRate);
    assert.equal((await progress('/progress/me', legacyMemberId)).body.member.totalTasks, 1);
    await progress('/progress', 'alice', 403);
    await progress('/progress', 'viewer', 403);
    await progress('/progress/me', 'viewer', 403);
    await progress('/progress/me?userId=bob', 'alice', 400);
    assert.deepEqual((await progress('/tasks?view=list', 'viewer')).body.items
      .find(({ id }) => id === 'insights-overdue').assigneeIds, ['alice', 'bob']);
    await work.collection('tasks').updateOne({ _id: localObjectId }, { $set: { status: 'DONE' } });
    const blockedAlert = (await progress('/alerts?type=BLOCKED')).body.items[0];
    assert.deepEqual(blockedAlert.blockedByTaskIds, []);
    assert.equal(blockedAlert.unresolvedDependencyCount, 1);
    assert.deepEqual((await progress('/tasks/insights-overdue')).body.blockedByTaskIds, ['other-task']);

    const dashboard = `/api/analytics/projects/${projectId}/dashboard`;
    assert.ok((await progress(dashboard)).body.data.tasksByMember.length > 0);
    assert.deepEqual((await progress(dashboard, 'alice')).body.data.tasksByMember, []);
    assert.deepEqual((await progress(dashboard, 'viewer')).body.data.tasksByMember, []);

    const feed = `/api/activities/projects/${projectId}`;
    assert.deepEqual((await progress(feed, 'viewer')).body.items, []);
    const card = await create('Create a feed entry', { projectId });
    const first = await assign(card.id, card.version, 'alice', { projectId });
    await assign(card.id, first.body.version, 'alice', { projectId });
    const board = (await progress('/kanban')).body;
    const inProgress = board.columns.find(({ statusGroup }) => statusGroup === 'IN_PROGRESS');
    await api('PATCH', `/tasks/${card.id}/placement`, {
      projectId, user: 'alice', status: 200,
      body: { version: first.body.version, targetColumnId: inProgress.id, beforeTaskId: null },
    });
    const outbox = work.collection('activity_outbox');
    const queued = await outbox.find({ 'payload.projectId': projectId }).toArray();
    assert.equal(queued.length, 3);
    const { ActivityPublisherService } = require('../../dist/common/services/activity-publisher.service');
    const publisher = boardApp.get(ActivityPublisherService);
    for (let attempt = 0; attempt < 10; attempt++) {
      await publisher.flushPending();
      if (!(await outbox.countDocuments({ 'payload.projectId': projectId }))) break;
    }
    const latest = (await progress(`${feed}?limit=2`, 'viewer')).body;
    assert.equal(latest.meta.total, 3);
    assert.deepEqual(latest.items.map(({ action }) => action), ['TASK_MOVED', 'TASK_REASSIGNED']);
    assert.equal((await progress(`${feed}?action=TASK_CREATED`, 'alice')).body.items[0].entityId, card.id);
    assert.equal((await progress(`/api/activities/projects/${otherProject}`)).body.items
      .some(({ entityId }) => entityId === card.id), false);

    await members.updateOne({ projectId, userId: 'alice' }, { $set: { deletedAt: new Date() } });
    await progress(feed, 'alice', 403);
    await progress(`${feed}/${latest.items[0].id}`, 'alice', 403);
    await progress('/alerts', 'alice', 403);
    await progress('/progress/me', 'alice', 403);
    await projects.updateOne({ _id: insightsId }, { $set: { deletedAt: new Date() } });
    await progress(feed, 'viewer', 403);
    await progress(`${feed}/${latest.items[0].id}`, 'viewer', 403);
    await progress('/alerts', 'owner', 403);
    await progress('/progress', 'owner', 403);
  });
});
