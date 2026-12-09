const assert = require('node:assert/strict');
const test = require('node:test');
const { WorkTaskRepository } = require('../../dist/modules/work-shared/work-task.repository');

function fakeStore(task) {
  const calls = { transactions: 0, changes: [], pushes: [] };
  const store = {
    transaction: async (projectId, run) => { calls.transactions += 1; return run('session-1'); },
    get: async () => task,
    change: async (projectId, current, event, session) => {
      calls.changes.push({ projectId, event, session });
      return { ...current, ...event.fields, version: (current.version ?? 1) + 1 };
    },
    tasks: { updateOne: async (filter, update, options) => { calls.pushes.push({ filter, update, options }); } },
  };
  return { store, calls };
}

test('setDependencies writes through TaskStore.change inside a project transaction', async () => {
  const { store, calls } = fakeStore({ _id: 't1', projectId: 'p1', version: 3, dependsOnTaskIds: [] });
  const repo = new WorkTaskRepository({}, store);
  await repo.setDependencies('p1', 't1', ['t0'], 'owner-1');
  assert.equal(calls.transactions, 1);
  assert.equal(calls.changes.length, 1);
  assert.equal(calls.changes[0].event.action, 'UPDATED');
  assert.equal(calls.changes[0].event.actorId, 'owner-1');
  assert.deepEqual(calls.changes[0].event.fields, { dependsOnTaskIds: ['t0'] });
  assert.equal(calls.changes[0].session, 'session-1');
});

test('changeDueDate checks the expected due date, bumps version via TaskStore and pushes dueDateHistory in the same transaction', async () => {
  const oldDue = new Date('2026-12-05T00:00:00Z');
  const newDue = new Date('2026-12-08T00:00:00Z');
  const entry = {
    previousDueDate: oldDue, newDueDate: newDue, changedAt: new Date('2026-12-01T08:00:00Z'),
    changedBy: 'owner-1', reason: 'Cần thêm thời gian kiểm thử', source: 'EXTENSION_REQUEST', extensionRequestId: 'ext-1',
  };

  const stale = fakeStore({ _id: 't1', projectId: 'p1', version: 2, dueDate: new Date('2026-12-06T00:00:00Z') });
  assert.equal(await new WorkTaskRepository({}, stale.store).changeDueDate('p1', 't1', oldDue, entry), false);
  assert.equal(stale.calls.changes.length, 0);
  assert.equal(stale.calls.pushes.length, 0);

  const ok = fakeStore({ _id: 't1', projectId: 'p1', version: 2, dueDate: oldDue });
  assert.equal(await new WorkTaskRepository({}, ok.store).changeDueDate('p1', 't1', oldDue, entry), true);
  const change = ok.calls.changes[0].event;
  assert.equal(change.action, 'UPDATED');
  assert.equal(change.actorId, 'owner-1');
  assert.deepEqual(change.fields, { dueDate: newDue });
  assert.match(change.reason, /ext-1/);
  assert.deepEqual(ok.calls.pushes[0].update, { $push: { dueDateHistory: entry } });
  assert.equal(ok.calls.pushes[0].options.session, 'session-1');
});

test('writes fail clearly when TaskStore is not wired', async () => {
  await assert.rejects(new WorkTaskRepository({}).setDependencies('p1', 't1', [], 'u'), /TaskStore is not available/);
});
