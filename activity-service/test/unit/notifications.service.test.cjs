const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ForbiddenException,
  GoneException,
  UnauthorizedException,
} = require('@nestjs/common');
const {
  NotificationDispatchService,
} = require('../../dist/modules/notifications/services/notification-dispatch.service');
const {
  NotificationOpenService,
} = require('../../dist/modules/notifications/services/notification-open.service');
const {
  InternalServiceGuard,
} = require('../../dist/common/guards/internal-service.guard');

const user = { userId: 'member-1', authorization: 'Bearer test' };

function notification(overrides = {}) {
  return {
    id: 'notification-1',
    recipientId: 'member-1',
    projectId: 'project-1',
    type: 'TASK_RESULT_REVIEWED',
    title: 'Approved',
    body: '',
    actorId: 'owner-1',
    target: { type: 'TASK_RESULT', id: 'result-1', taskId: 'task-1' },
    readAt: null,
    saved: 0,
    async save() {
      this.saved += 1;
    },
    ...overrides,
  };
}

function records(entry) {
  return {
    getOwned: async () => entry,
    toResponse: (value) => ({ id: value.id, isRead: value.readAt !== null }),
  };
}

test('dispatch upserts one notification per recipient and skips the actor', async () => {
  const operations = [];
  const service = new NotificationDispatchService({
    model: {
      bulkWrite: async (ops) => {
        operations.push(...ops);
        return { upsertedCount: ops.length };
      },
    },
  });

  const result = await service.dispatch({
    sourceEventId: 'event-1',
    projectId: 'project-1',
    recipientIds: ['member-1', 'member-1', 'owner-1', 'member-2'],
    type: 'EVIDENCE_REVIEWED',
    title: 'Reviewed',
    actorId: 'owner-1',
    target: { type: 'EVIDENCE', id: 'evidence-1', taskId: null },
  });

  assert.deepEqual(result, { requested: 2, created: 2 });
  assert.deepEqual(
    operations.map((op) => op.updateOne.filter),
    [
      { sourceEventId: 'event-1', recipientId: 'member-1' },
      { sourceEventId: 'event-1', recipientId: 'member-2' },
    ],
  );
  assert.equal(operations[0].updateOne.upsert, true);
  assert.equal(operations[0].updateOne.update.$setOnInsert.readAt, null);
});

test('opening a notification for a deleted object returns 410 and stays unread', async () => {
  const entry = notification();
  const service = new NotificationOpenService(
    records(entry),
    { getProjectRole: async () => 'MEMBER' },
    { findObject: async () => null },
  );

  await assert.rejects(service.open('notification-1', user), GoneException);
  assert.equal(entry.saved, 0);
});

test('opening a notification re-checks current project membership', async () => {
  let lookedUp = false;
  const service = new NotificationOpenService(
    records(notification()),
    {
      getProjectRole: async () => {
        throw new ForbiddenException('You are no longer a member of this project');
      },
    },
    {
      findObject: async () => {
        lookedUp = true;
        return null;
      },
    },
  );

  await assert.rejects(service.open('notification-1', user), ForbiddenException);
  assert.equal(lookedUp, false);
});

test('opening a valid notification marks it read and returns the target', async () => {
  const entry = notification();
  const service = new NotificationOpenService(
    records(entry),
    { getProjectRole: async () => 'VIEWER' },
    {
      findObject: async (projectId, type, id) => ({
        type,
        id,
        projectId,
        title: 'Result #1',
        taskId: 'task-1',
      }),
    },
  );

  const opened = await service.open('notification-1', user);

  assert.equal(opened.role, 'VIEWER');
  assert.equal(opened.object.id, 'result-1');
  assert.equal(opened.notification.isRead, true);
  assert.equal(entry.saved, 1);
});

test('internal endpoints reject a wrong service token', () => {
  const previous = process.env.INTERNAL_SERVICE_TOKEN;
  process.env.INTERNAL_SERVICE_TOKEN = 'secret-token';
  const guard = new InternalServiceGuard();
  const context = (token) => ({
    switchToHttp: () => ({
      getRequest: () => ({ headers: { 'x-internal-token': token } }),
    }),
  });

  try {
    assert.equal(guard.canActivate(context('secret-token')), true);
    assert.throws(() => guard.canActivate(context('wrong-token!')), UnauthorizedException);
    assert.throws(() => guard.canActivate(context(undefined)), UnauthorizedException);
  } finally {
    if (previous === undefined) {
      delete process.env.INTERNAL_SERVICE_TOKEN;
    } else {
      process.env.INTERNAL_SERVICE_TOKEN = previous;
    }
  }
});
