const assert = require('node:assert/strict');
const test = require('node:test');
const { ConflictException, ForbiddenException, NotFoundException } = require('@nestjs/common');
const { ProjectRole } = require('../../dist/common/access/project-access.types');
const { ProjectResourceService } = require('../../dist/modules/requirements-evidence/services/project-resource.service');
const { RequirementEvidenceService } = require('../../dist/modules/requirements-evidence/services/requirement-evidence.service');
const { TaskResultReviewService } = require('../../dist/modules/task-results/services/task-result-review.service');
const { TaskResultDecision, TaskResultStatus } = require('../../dist/modules/task-results/schemas/task-result.schema');
const { findUnblockedDependents, TaskUnblockNotifier } = require('../../dist/modules/work-shared/task-unblock.notifier');

const owner = { userId: 'owner-1', userName: 'Owner', role: ProjectRole.OWNER, authorization: 'Bearer t' };
const member = { ...owner, userId: 'member-1', role: ProjectRole.MEMBER };

function task(id, extra = {}) {
  return { id, title: id, status: 'TODO', assigneeIds: ['member-1'], dueDate: null, dependsOnTaskIds: [], deleted: false, ...extra };
}

function resourceService(record) {
  const updates = [];
  const collection = () => ({
      findOne: async () => record,
      updateOne: async (filter, update) => {
        updates.push({ filter, update });
        return { matchedCount: record && !record.deletedAt && filter.deletedAt === null ? 1 : 0 };
      },
    });
  const connection = {
    db: {
      collection: () => {
        const c = collection();
        return {
          findOne: async (filter) => (filter?.deletedAt === null && record?.deletedAt ? null : c.findOne(filter)),
          updateOne: c.updateOne,
        };
      },
    },
  };
  return { service: new ProjectResourceService(connection), updates };
}

test('soft-deleted requirements are treated as not in the project, and cannot be accepted', async () => {
  const { service } = resourceService({ _id: 'r1', projectId: 'p1', deletedAt: new Date() });
  await assert.rejects(service.assertRequirementInProject('p1', 'r1'), NotFoundException);
  await assert.doesNotReject(resourceService({ _id: 'r1', projectId: 'p1', deletedAt: null }).service.assertRequirementInProject('p1', 'r1'));

  const accept = resourceService({ _id: 'r1', projectId: 'p1', deletedAt: null });
  await accept.service.acceptRequirement('p1', 'r1', 'owner-1', 'ok');
  assert.equal(accept.updates[0].filter.deletedAt, null, 'accept filter excludes deleted requirements');

  assert.equal(await resourceService({ acceptance: { status: 'ACCEPTED' } }).service.isRequirementAccepted('p1', 'r1'), true);
  assert.equal(await resourceService({ acceptance: null }).service.isRequirementAccepted('p1', 'r1'), false);
});

function unlinkHarness({ link, accepted = false, otherLinksRemain = false }) {
  const evidence = { requirementIds: ['r1', 'r2'], saved: 0, async save() { this.saved += 1; } };
  const calls = { deleted: [] };
  const linkModel = {
    findOne: () => ({ exec: async () => link }),
    deleteOne: (filter) => ({ exec: async () => { calls.deleted.push(filter); return { deletedCount: 1 }; } }),
    exists: () => ({ exec: async () => (otherLinksRemain ? { _id: 'other' } : null) }),
  };
  const projectResourceService = {
    assertRequirementInProject: async () => undefined,
    isRequirementAccepted: async () => accepted,
  };
  const evidenceRecordService = {
    assertOwnerOrMember: (access) => {
      if (access.role === ProjectRole.VIEWER) throw new ForbiddenException('viewer');
    },
    getEvidence: async () => evidence,
  };
  return { service: new RequirementEvidenceService(linkModel, projectResourceService, evidenceRecordService), evidence, calls };
}

const link = { _id: 'l1', projectId: 'p1', requirementId: 'r1', taskId: 't1', evidenceId: 'e1', createdBy: 'member-2' };

test('Owner unlinks evidence; requirementId is removed from the evidence when no other link remains', async () => {
  const h = unlinkHarness({ link });
  const res = await h.service.unlinkRequirementEvidence('p1', 'r1', 'l1', owner);
  assert.deepEqual(res, { id: 'l1', projectId: 'p1', requirementId: 'r1', taskId: 't1', evidenceId: 'e1' });
  assert.equal(h.calls.deleted.length, 1);
  assert.deepEqual(h.evidence.requirementIds, ['r2']);
  assert.equal(h.evidence.saved, 1);
});

test('unlink keeps the evidence requirement when another link still uses it', async () => {
  const h = unlinkHarness({ link, otherLinksRemain: true });
  await h.service.unlinkRequirementEvidence('p1', 'r1', 'l1', owner);
  assert.deepEqual(h.evidence.requirementIds, ['r1', 'r2']);
  assert.equal(h.evidence.saved, 0);
});

test('unlink guards: member only own links, never after acceptance, 404 when missing, viewer refused', async () => {
  await assert.rejects(unlinkHarness({ link }).service.unlinkRequirementEvidence('p1', 'r1', 'l1', member), ForbiddenException);
  await assert.doesNotReject(unlinkHarness({ link: { ...link, createdBy: 'member-1' } }).service.unlinkRequirementEvidence('p1', 'r1', 'l1', member));
  await assert.rejects(unlinkHarness({ link, accepted: true }).service.unlinkRequirementEvidence('p1', 'r1', 'l1', owner), ConflictException);
  await assert.rejects(unlinkHarness({ link: null }).service.unlinkRequirementEvidence('p1', 'r1', 'missing', owner), NotFoundException);
  await assert.rejects(
    unlinkHarness({ link }).service.unlinkRequirementEvidence('p1', 'r1', 'l1', { ...owner, role: ProjectRole.VIEWER }),
    ForbiddenException,
  );
});

test('findUnblockedDependents only returns dependents whose remaining prerequisites are all done', () => {
  const tasks = [
    task('done-now', { status: 'REVIEW' }),
    task('a', { dependsOnTaskIds: ['done-now'] }),
    task('b', { dependsOnTaskIds: ['done-now', 'other'] }),
    task('other', { status: 'IN_PROGRESS' }),
    task('c', { dependsOnTaskIds: ['done-now', 'finished', 'gone'] }),
    task('finished', { status: 'DONE' }),
    task('gone', { deleted: true }),
    task('already', { status: 'DONE', dependsOnTaskIds: ['done-now'] }),
    task('deleted-dep', { deleted: true, dependsOnTaskIds: ['done-now'] }),
  ];
  assert.deepEqual(findUnblockedDependents('done-now', tasks).map((t) => t.id), ['a', 'c']);
});

test('notifier publishes one TASK_UNBLOCKED event per unblocked task to its assignees (not the approver)', async () => {
  const published = [];
  const repo = {
    listProject: async () => [
      task('p', { status: 'DONE' }),
      task('a', { dependsOnTaskIds: ['p'], assigneeIds: ['member-1', 'owner-1'] }),
      task('b', { dependsOnTaskIds: ['p'], assigneeIds: ['owner-1'] }),
    ],
  };
  const notifier = new TaskUnblockNotifier(repo, { publish: async (event) => published.push(event) });
  assert.equal(await notifier.notifyUnblocked('p1', 'p', owner), 2);
  assert.equal(published[0].action, 'TASK_UNBLOCKED');
  assert.equal(published[0].entityId, 'a');
  assert.deepEqual(published[0].notification.recipientIds, ['member-1']);
  assert.equal(published[1].notification, undefined, 'no self-notification when the approver is the only assignee');
});

test('notifier never throws', async () => {
  const notifier = new TaskUnblockNotifier({ listProject: async () => { throw new Error('db down'); } }, { publish: async () => {} });
  assert.equal(await notifier.notifyUnblocked('p1', 'p', owner), 0);
});

function reviewHarness(notifier) {
  const store = { transaction: async () => ({ id: 'res-1', status: TaskResultStatus.APPROVED }) };
  const service = new TaskResultReviewService(
    {},
    { getResult: async () => undefined, toResponse: (value) => value },
    store,
    {},
    {},
    notifier,
  );
  return service;
}

test('approving a task result triggers unblock notifications; requesting changes does not', async () => {
  const calls = [];
  const notifier = { notifyUnblocked: async (...args) => calls.push(args) };
  await reviewHarness(notifier).review('p1', 'task-1', 'res-1', { decision: TaskResultDecision.APPROVED }, owner);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 2), ['p1', 'task-1']);

  await reviewHarness(notifier).review('p1', 'task-1', 'res-1', { decision: TaskResultDecision.CHANGES_REQUESTED, reason: 'Fix' }, owner);
  assert.equal(calls.length, 1);
  await assert.doesNotReject(reviewHarness(undefined).review('p1', 'task-1', 'res-1', { decision: TaskResultDecision.APPROVED }, owner));
});
