const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const { BadRequestException } = require('@nestjs/common');
const {
  ActivityIngestionService,
} = require('../../dist/modules/activities/services/activity-ingestion.service');
const {
  ActivityQueryService,
} = require('../../dist/modules/activities/services/activity-query.service');
const {
  ActivitySchema,
  ActivityImmutableError,
} = require('../../dist/modules/activities/schemas/activity.schema');
const {
  toMetadata,
} = require('../../dist/common/interfaces/activity-event.interface');

function event(overrides = {}) {
  return {
    eventId: 'event-1',
    source: 'WORK',
    projectId: 'project-1',
    actorId: 'owner-1',
    actorName: 'Owner',
    action: 'TASK_RESULT_REVIEWED',
    entityType: 'TASK_RESULT',
    entityId: 'result-1',
    summary: 'Approved result #1',
    metadata: { attempt: 1 },
    occurredAt: '2026-11-26T08:00:00.000Z',
    notification: {
      recipientIds: ['member-1'],
      type: 'TASK_RESULT_REVIEWED',
      title: 'Your result was approved',
      target: { type: 'TASK_RESULT', id: 'result-1', taskId: 'task-1' },
    },
    ...overrides,
  };
}

function storedActivity(data) {
  return { id: 'activity-1', recordedAt: new Date(), ...data };
}

test('a new event is stored once and fans out its notification', async () => {
  const created = [];
  const dispatched = [];
  const service = new ActivityIngestionService(
    {
      findOne: async () => null,
      create: async (data) => {
        created.push(data);
        return storedActivity(data);
      },
    },
    {
      dispatch: async (request) => {
        dispatched.push(request);
        return { requested: 1, created: 1 };
      },
    },
  );

  const result = await service.record(event());

  assert.equal(result.created, true);
  assert.equal(result.notificationsCreated, 1);
  assert.equal(created.length, 1);
  assert.ok(created[0].occurredAt instanceof Date);
  assert.equal(dispatched[0].sourceEventId, 'event-1');
  assert.deepEqual(dispatched[0].recipientIds, ['member-1']);
});

test('a redelivered event is not stored twice', async () => {
  let creates = 0;
  const service = new ActivityIngestionService(
    {
      findOne: async () => storedActivity(event()),
      create: async () => {
        creates += 1;
      },
    },
    { dispatch: async () => ({ requested: 1, created: 0 }) },
  );

  const result = await service.record(event());

  assert.equal(result.created, false);
  assert.equal(result.notificationsCreated, 0);
  assert.equal(creates, 0);
});

test('a concurrent duplicate insert resolves to the existing entry', async () => {
  let lookups = 0;
  const service = new ActivityIngestionService(
    {
      findOne: async () => {
        lookups += 1;
        return lookups === 1 ? null : storedActivity(event());
      },
      create: async () => {
        throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
      },
    },
    { dispatch: async () => ({ requested: 0, created: 0 }) },
  );

  const result = await service.record(event({ notification: undefined }));

  assert.equal(result.created, false);
  assert.equal(result.activity.eventId, 'event-1');
});

test('the activity filter is scoped to the project and validates the date range', () => {
  const service = new ActivityQueryService({});
  const filter = service.buildFilter('project-1', {
    action: 'DOCUMENT_UPLOADED',
    source: 'WORK',
    from: '2026-11-01T00:00:00.000Z',
  });

  assert.equal(filter.projectId, 'project-1');
  assert.equal(filter.action, 'DOCUMENT_UPLOADED');
  assert.equal(filter.source, 'WORK');
  assert.ok(filter.occurredAt.$gte instanceof Date);
  assert.equal(filter.occurredAt.$lte, undefined);

  assert.throws(
    () =>
      service.buildFilter('project-1', {
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-11-01T00:00:00.000Z',
      }),
    BadRequestException,
  );
});

test('activity entries cannot be updated or deleted through the model', async () => {
  const Activity = mongoose.model('ActivityImmutabilityTest', ActivitySchema);

  await assert.rejects(
    Activity.updateOne({ eventId: 'event-1' }, { summary: 'edited' }).exec(),
    ActivityImmutableError,
  );
  await assert.rejects(
    Activity.deleteMany({ projectId: 'project-1' }).exec(),
    ActivityImmutableError,
  );
});

test('metadata keeps only primitive values', () => {
  assert.deepEqual(
    toMetadata({ attempt: 2, ok: true, note: 'x', nested: { a: 1 }, list: [1] }),
    { attempt: 2, ok: true, note: 'x' },
  );
  assert.deepEqual(toMetadata(['a']), {});
});
