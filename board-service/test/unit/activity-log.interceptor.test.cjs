const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ActivityLogInterceptor,
} = require('../../dist/common/interceptors/activity-log.interceptor');
const {
  ActivityPublisherService,
} = require('../../dist/common/services/activity-publisher.service');

const request = {
  params: { projectId: 'project-1', taskId: 'task-1' },
  projectAccess: {
    userId: 'owner-1',
    userName: 'Owner',
    role: 'OWNER',
    authorization: 'Bearer test',
  },
};

test('the interceptor builds a project activity and never notifies the actor', () => {
  const interceptor = new ActivityLogInterceptor({}, {});
  const event = interceptor.buildEvent(
    {
      action: 'TASK_RESULT_REVIEWED',
      entityType: 'TASK_RESULT',
      entityId: ({ response }) => response.id,
      summary: () => 'Approved',
      notify: ({ response }) => ({
        recipientIds: [response.submittedBy, 'owner-1'],
        type: 'TASK_RESULT_REVIEWED',
        title: 'Approved',
        target: { type: 'TASK_RESULT', id: response.id, taskId: 'task-1' },
      }),
    },
    request,
    { id: 'result-1', submittedBy: 'member-1' },
  );

  assert.equal(event.projectId, 'project-1');
  assert.equal(event.actorId, 'owner-1');
  assert.equal(event.source, 'WORK');
  assert.equal(event.entityId, 'result-1');
  assert.deepEqual(event.notification.recipientIds, ['member-1']);
  assert.match(event.eventId, /^[0-9a-f-]{36}$/);
});

test('an activity without other recipients carries no notification', () => {
  const interceptor = new ActivityLogInterceptor({}, {});
  const event = interceptor.buildEvent(
    {
      action: 'EVIDENCE_REVIEWED',
      entityType: 'EVIDENCE',
      entityId: () => 'evidence-1',
      summary: () => 'Reviewed',
      notify: () => ({
        recipientIds: ['owner-1'],
        type: 'EVIDENCE_REVIEWED',
        title: 'Reviewed',
        target: { type: 'EVIDENCE', id: 'evidence-1' },
      }),
    },
    request,
    {},
  );
  assert.equal(event.notification, undefined);
});

test('an unreachable activity service queues the event in the outbox', async () => {
  const upserts = [];
  const publisher = new ActivityPublisherService(
    {
      send: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    },
    {
      updateOne: async (filter, update, options) => {
        upserts.push({ filter, update, options });
      },
    },
  );

  await publisher.publish({ eventId: 'event-1' });

  assert.equal(upserts.length, 1);
  assert.deepEqual(upserts[0].filter, { eventId: 'event-1' });
  assert.equal(upserts[0].update.$setOnInsert.status, 'PENDING');
  assert.equal(upserts[0].options.upsert, true);
});

test('queued events are delivered and removed when the service recovers', async () => {
  const deleted = [];
  const entry = {
    _id: 'outbox-1',
    payload: { eventId: 'event-1' },
    attempts: 1,
  };
  const sent = [];
  const publisher = new ActivityPublisherService(
    { send: async (payload) => sent.push(payload.eventId) },
    {
      find: () => ({
        sort: () => ({ limit: () => ({ exec: async () => [entry] }) }),
      }),
      deleteOne: (filter) => {
        deleted.push(filter._id);
        return { exec: async () => ({}) };
      },
    },
  );

  assert.equal(await publisher.flushPending(), 1);
  assert.deepEqual(sent, ['event-1']);
  assert.deepEqual(deleted, ['outbox-1']);
});
