const assert = require('node:assert/strict');
const test = require('node:test');
const { BadRequestException, ConflictException, ForbiddenException, NotFoundException } = require('@nestjs/common');
const { ProjectRole } = require('../../dist/common/access/project-access.types');
const { toWorkTask, normalizeTaskStatus } = require('../../dist/modules/work-shared/work-task.repository');
const depRules = require('../../dist/modules/task-dependencies/services/task-dependency.rules');
const { buildDependencyView } = require('../../dist/modules/task-dependencies/services/task-dependency.service');
const blockerRules = require('../../dist/modules/task-blockers/services/task-blocker.rules');
const extRules = require('../../dist/modules/task-extensions/services/task-extension.rules');
const { TaskExtensionService, DUE_DATE_CHANGED_REASON } = require('../../dist/modules/task-extensions/services/task-extension.service');
const { ExtensionDecision, ExtensionStatus } = require('../../dist/modules/task-extensions/schemas/extension-request.schema');
const reqRules = require('../../dist/modules/project-requirements/services/requirement.rules');

const member = { userId: 'member-1', userName: 'M', role: ProjectRole.MEMBER, authorization: 'Bearer t' };
const other = { ...member, userId: 'member-2' };
const owner = { ...member, userId: 'owner-1', role: ProjectRole.OWNER };
const viewer = { ...member, userId: 'viewer-1', role: ProjectRole.VIEWER };

function task(overrides = {}) {
  return {
    id: 't1',
    title: 'Login API',
    status: 'IN_PROGRESS',
    assigneeIds: ['member-1'],
    dueDate: new Date('2026-12-05T10:00:00Z'),
    dependsOnTaskIds: [],
    deleted: false,
    ...overrides,
  };
}

test('toWorkTask merges assigneeId/assigneeIds, normalizes status and keeps deleted flag', () => {
  const t = toWorkTask({ _id: 'x', status: 'completed', assigneeId: 'a', assigneeIds: ['a', 'b'], dueDate: '2026-12-01T00:00:00Z', deletedAt: new Date() });
  assert.deepEqual(t.assigneeIds, ['a', 'b']);
  assert.equal(t.status, 'DONE');
  assert.equal(t.dueDate.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(t.deleted, true);
  assert.equal(normalizeTaskStatus(undefined), 'TODO');
  assert.equal(normalizeTaskStatus('In Review'), 'REVIEW');
});

test('prerequisites must exist in project, not be self, and must not create a cycle', () => {
  const tasks = [
    task({ id: 'a', dependsOnTaskIds: ['b'] }),
    task({ id: 'b', dependsOnTaskIds: ['c'] }),
    task({ id: 'c' }),
    task({ id: 'gone', deleted: true }),
  ];
  assert.throws(() => depRules.validatePrerequisites('a', ['a'], tasks), BadRequestException);
  assert.throws(() => depRules.validatePrerequisites('a', ['zzz'], tasks), BadRequestException);
  assert.throws(() => depRules.validatePrerequisites('a', ['gone'], tasks), BadRequestException);
  assert.throws(() => depRules.validatePrerequisites('c', ['a'], tasks), (err) => err instanceof ConflictException && /c -> a -> b -> c/.test(err.message));
  assert.doesNotThrow(() => depRules.validatePrerequisites('a', ['b', 'c'], tasks));
});

test('only Owner or the assignee can edit dependencies', () => {
  assert.doesNotThrow(() => depRules.assertCanEditDependencies(task(), member));
  assert.doesNotThrow(() => depRules.assertCanEditDependencies(task(), owner));
  assert.throws(() => depRules.assertCanEditDependencies(task(), other), ForbiddenException);
  assert.throws(() => depRules.assertCanEditDependencies(task(), viewer), ForbiddenException);
});

test('dependency view marks blocked tasks and dependents', () => {
  const tasks = [
    task({ id: 'a', dependsOnTaskIds: ['b', 'c', 'gone', 'missing'] }),
    task({ id: 'b', status: 'DONE' }),
    task({ id: 'c', status: 'TODO' }),
    task({ id: 'gone', deleted: true }),
  ];
  const view = buildDependencyView(tasks[0], tasks);
  assert.equal(view.blocked, true);
  assert.deepEqual(view.blockingTaskIds, ['c']);
  assert.deepEqual(view.prerequisites.map((p) => p.state), ['DONE', 'PENDING', 'DELETED', 'MISSING']);
  assert.deepEqual(buildDependencyView(tasks[2], tasks).dependents.map((d) => d.taskId), ['a']);
});

test('dependency issues detect missing/deleted prerequisites, started-while-blocked, reopened prerequisite and cycles', () => {
  const issues = depRules.findDependencyIssues([
    task({ id: 'a', status: 'IN_PROGRESS', dependsOnTaskIds: ['p'] }),
    task({ id: 'p', status: 'TODO' }),
    task({ id: 'd', status: 'DONE', dependsOnTaskIds: ['p'] }),
    task({ id: 'x', status: 'TODO', dependsOnTaskIds: ['gone', 'missing'] }),
    task({ id: 'gone', deleted: true }),
    task({ id: 'c1', status: 'TODO', dependsOnTaskIds: ['c2'] }),
    task({ id: 'c2', status: 'TODO', dependsOnTaskIds: ['c1'] }),
  ]);
  const types = issues.map((i) => `${i.type}:${i.taskId}`).sort();
  assert.deepEqual(types, [
    'CYCLE:c1',
    'DELETED_PREREQUISITE:x',
    'MISSING_PREREQUISITE:x',
    'PREREQUISITE_REOPENED:d',
    'STARTED_WHILE_BLOCKED:a',
  ]);
});

test('task.update permission gates dependencies, blockers and extension requests; Owner always allowed', () => {
  const { canUpdateTasks } = require('../../dist/modules/work-shared/work-policy');
  const withUpdate = { ...member, permissions: ['task.read', 'task.update'] };
  const withoutUpdate = { ...member, permissions: ['task.read'] };
  const viewerWithUpdate = { ...viewer, permissions: ['task.update'] };
  assert.equal(canUpdateTasks(owner), true);
  assert.equal(canUpdateTasks({ ...owner, permissions: ['task.read'] }), true);
  assert.equal(canUpdateTasks(withUpdate), true);
  assert.equal(canUpdateTasks(withoutUpdate), false);
  assert.equal(canUpdateTasks(viewerWithUpdate), true, 'custom role ticked with task.update');
  assert.equal(canUpdateTasks(member), true, 'old workspace without permission list keeps Member behaviour');
  assert.equal(canUpdateTasks(viewer), false);

  assert.doesNotThrow(() => depRules.assertCanEditDependencies(task(), withUpdate));
  assert.throws(() => depRules.assertCanEditDependencies(task(), withoutUpdate), ForbiddenException);
  assert.throws(() => blockerRules.assertCanReportBlocker(task(), withoutUpdate), ForbiddenException);
  assert.throws(() => blockerRules.assertCanResolveBlocker(task(), { createdBy: 'member-1' }, withoutUpdate), ForbiddenException);
  const now = new Date('2026-12-01T00:00:00Z');
  const later = new Date('2026-12-20T00:00:00Z');
  assert.throws(() => extRules.assertCanRequestExtension(task(), withoutUpdate, later, now), ForbiddenException);
  assert.throws(() => extRules.assertCanRequestExtension(task(), { ...other, permissions: ['task.update'] }, later, now), ForbiddenException);
});

test('blockers: Owner or assignee reports; Owner, reporter or assignee resolves', () => {
  assert.doesNotThrow(() => blockerRules.assertCanReportBlocker(task(), member));
  assert.doesNotThrow(() => blockerRules.assertCanReportBlocker(task(), owner));
  assert.throws(() => blockerRules.assertCanReportBlocker(task(), other), ForbiddenException);
  assert.throws(() => blockerRules.assertCanReportBlocker(task(), viewer), ForbiddenException);
  assert.doesNotThrow(() => blockerRules.assertCanResolveBlocker(task(), { createdBy: 'member-2' }, other));
  assert.throws(() => blockerRules.assertCanResolveBlocker(task(), { createdBy: 'owner-1' }, other), ForbiddenException);
});

test('extension request: assignee only, task not done, new date in future and after current due date', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const later = new Date('2026-12-10T00:00:00Z');
  assert.doesNotThrow(() => extRules.assertCanRequestExtension(task(), member, later, now));
  assert.throws(() => extRules.assertCanRequestExtension(task(), other, later, now), ForbiddenException);
  assert.throws(() => extRules.assertCanRequestExtension(task({ status: 'DONE' }), member, later, now), ConflictException);
  assert.throws(() => extRules.assertCanRequestExtension(task(), member, new Date('2026-11-30T00:00:00Z'), now), BadRequestException);
  assert.throws(() => extRules.assertCanRequestExtension(task(), member, new Date('2026-12-04T00:00:00Z'), now), BadRequestException);
});

test('extension decision: Owner only, never own request, rejection needs reason', () => {
  const pending = { status: ExtensionStatus.PENDING, requestedBy: 'member-1' };
  assert.doesNotThrow(() => extRules.assertCanDecideExtension(pending, owner, ExtensionDecision.APPROVED));
  assert.throws(() => extRules.assertCanDecideExtension(pending, member, ExtensionDecision.APPROVED), ForbiddenException);
  assert.throws(() => extRules.assertCanDecideExtension({ ...pending, requestedBy: 'owner-1' }, owner, ExtensionDecision.APPROVED), ForbiddenException);
  assert.throws(() => extRules.assertCanDecideExtension(pending, owner, ExtensionDecision.REJECTED, '  '), BadRequestException);
  assert.throws(() => extRules.assertCanDecideExtension({ ...pending, status: ExtensionStatus.APPROVED }, owner, ExtensionDecision.APPROVED), ConflictException);
  assert.throws(() => extRules.assertCanCancelExtension(pending, other), ForbiddenException);
});

function extensionHarness({ dueChangeSucceeds }) {
  const request = {
    _id: 'r1',
    projectId: 'p1',
    taskId: 't1',
    requestedBy: 'member-1',
    currentDueDate: new Date('2026-12-05T10:00:00Z'),
    requestedDueDate: new Date('2026-12-10T10:00:00Z'),
    reason: 'Blocked by API',
    status: ExtensionStatus.PENDING,
    createdAt: new Date(),
  };
  const calls = { dueChanges: [], updates: [] };
  const model = {
    findOne: () => ({ lean: async () => ({ ...request }) }),
    findOneAndUpdate: (filter, update) => ({
      lean: async () => {
        if (filter.status !== request.status) return null;
        Object.assign(request, update.$set);
        return { ...request };
      },
    }),
    updateOne: async (filter, update) => {
      calls.updates.push(update.$set);
      if (filter.status === request.status) Object.assign(request, update.$set);
    },
  };
  const tasks = {
    changeDueDate: async (projectId, taskId, expected, entry) => {
      calls.dueChanges.push({ expected, entry });
      return dueChangeSucceeds;
    },
  };
  return { service: new TaskExtensionService(model, tasks), request, calls };
}

test('approving an extension moves the task due date with history, guarded by the due date at request time', async () => {
  const { service, request, calls } = extensionHarness({ dueChangeSucceeds: true });
  const res = await service.decide('p1', 't1', 'r1', { decision: ExtensionDecision.APPROVED }, owner);
  assert.equal(res.status, ExtensionStatus.APPROVED);
  assert.equal(calls.dueChanges.length, 1);
  assert.equal(calls.dueChanges[0].expected.toISOString(), '2026-12-05T10:00:00.000Z');
  assert.equal(calls.dueChanges[0].entry.newDueDate.toISOString(), '2026-12-10T10:00:00.000Z');
  assert.equal(calls.dueChanges[0].entry.extensionRequestId, 'r1');
  await assert.rejects(service.decide('p1', 't1', 'r1', { decision: ExtensionDecision.APPROVED }, owner), ConflictException);
  assert.equal(request.status, ExtensionStatus.APPROVED);
});

test('approval fails closed when the due date changed meanwhile: request cancelled, no overwrite', async () => {
  const { service, request } = extensionHarness({ dueChangeSucceeds: false });
  await assert.rejects(
    service.decide('p1', 't1', 'r1', { decision: ExtensionDecision.APPROVED }, owner),
    (err) => err instanceof ConflictException && err.message === DUE_DATE_CHANGED_REASON,
  );
  assert.equal(request.status, ExtensionStatus.CANCELLED);
});

test('rejecting an extension never touches the task due date', async () => {
  const { service, calls } = extensionHarness({ dueChangeSucceeds: true });
  const res = await service.decide('p1', 't1', 'r1', { decision: ExtensionDecision.REJECTED, reason: 'Không đủ lý do' }, owner);
  assert.equal(res.status, ExtensionStatus.REJECTED);
  assert.equal(res.decisionReason, 'Không đủ lý do');
  assert.equal(calls.dueChanges.length, 0);
});

test('requirement codes, edit lock after acceptance, and delete guard on linked evidence', () => {
  assert.equal(reqRules.formatRequirementCode(1), 'REQ-001');
  assert.equal(reqRules.formatRequirementCode(1234), 'REQ-1234');
  assert.throws(() => reqRules.assertCanEditRequirement({ acceptance: null }, {}), BadRequestException);
  assert.doesNotThrow(() => reqRules.assertCanEditRequirement({ acceptance: null }, { title: 'x' }));
  assert.throws(() => reqRules.assertCanEditRequirement({ acceptance: { status: 'ACCEPTED' } }, { title: 'x' }), ConflictException);
  assert.doesNotThrow(() => reqRules.assertCanDeleteRequirement(0));
  assert.throws(() => reqRules.assertCanDeleteRequirement(2), ConflictException);
});
