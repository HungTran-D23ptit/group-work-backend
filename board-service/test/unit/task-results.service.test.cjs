const assert = require('node:assert/strict');
const test = require('node:test');
const {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} = require('@nestjs/common');
const { of } = require('rxjs');
const {
  ProjectRole,
} = require('../../dist/common/access/project-access.types');
const {
  WorkspaceClient,
} = require('../../dist/common/clients/workspace.client');
const {
  TaskResultDecision,
  TaskResultStatus,
} = require('../../dist/modules/task-results/schemas/task-result.schema');
const {
  assertApprovalAllowed,
  assertReviewAllowed,
  assertSubmissionAllowed,
} = require('../../dist/modules/task-results/services/task-result.rules');
const {
  TaskResultReviewService,
} = require('../../dist/modules/task-results/services/task-result-review.service');

const member = {
  userId: 'member-1',
  userName: 'Member',
  role: ProjectRole.MEMBER,
  authorization: 'Bearer test',
};
const owner = { ...member, userId: 'owner-1', role: ProjectRole.OWNER };

function submissionInput(overrides = {}) {
  return {
    task: {
      id: 'task-1',
      title: 'Login API',
      status: 'IN_PROGRESS',
      assigneeIds: ['member-1'],
      dependsOnTaskIds: [],
    },
    access: member,
    hasPendingSubmission: false,
    blockedByTaskIds: [],
    policyMode: 'OPTIONAL',
    requestedEvidenceIds: [],
    evidence: [],
    ...overrides,
  };
}

test('a member who is not assigned cannot submit the task result', () => {
  assert.throws(
    () =>
      assertSubmissionAllowed(
        submissionInput({ access: { ...member, userId: 'member-2' } }),
      ),
    ForbiddenException,
  );
});

test('a second result cannot be submitted while one is pending', () => {
  assert.throws(
    () => assertSubmissionAllowed(submissionInput({ hasPendingSubmission: true })),
    ConflictException,
  );
});

test('all prerequisite tasks must be done before submitting', () => {
  assert.throws(
    () =>
      assertSubmissionAllowed(
        submissionInput({
          blockedByTaskIds: ['task-2'],
        }),
      ),
    (error) =>
      error instanceof ConflictException && /task-2/.test(error.message),
  );
});

test('the before-approval policy requires attached evidence', () => {
  assert.throws(
    () => assertSubmissionAllowed(submissionInput({ policyMode: 'BEFORE_APPROVAL' })),
    BadRequestException,
  );
  assert.doesNotThrow(() =>
    assertSubmissionAllowed(
      submissionInput({
        policyMode: 'BEFORE_APPROVAL',
        requestedEvidenceIds: ['evidence-1'],
        evidence: [{ id: 'evidence-1', taskId: 'task-1', status: 'SUBMITTED' }],
      }),
    ),
  );
});

test('evidence from another task or withdrawn evidence is rejected', () => {
  assert.throws(
    () =>
      assertSubmissionAllowed(
        submissionInput({
          requestedEvidenceIds: ['evidence-1'],
          evidence: [{ id: 'evidence-1', taskId: 'task-9', status: 'SUBMITTED' }],
        }),
      ),
    BadRequestException,
  );
  assert.throws(
    () =>
      assertSubmissionAllowed(
        submissionInput({
          requestedEvidenceIds: ['evidence-1'],
          evidence: [{ id: 'evidence-1', taskId: 'task-1', status: 'WITHDRAWN' }],
        }),
      ),
    ConflictException,
  );
});

test('owners cannot review their own result by default and must give a reason for changes', () => {
  const review = {
    status: TaskResultStatus.PENDING,
    submittedBy: 'owner-1',
    access: owner,
    decision: TaskResultDecision.APPROVED,
    reason: null,
  };
  assert.throws(() => assertReviewAllowed(review), ForbiddenException);
  assert.doesNotThrow(() =>
    assertReviewAllowed({
      ...review,
      allowSelfApproval: true,
    }),
  );
  assert.throws(
    () =>
      assertReviewAllowed({
        ...review,
        submittedBy: 'member-1',
        decision: TaskResultDecision.CHANGES_REQUESTED,
      }),
    BadRequestException,
  );
  assert.throws(
    () =>
      assertReviewAllowed({
        ...review,
        submittedBy: 'member-1',
        status: TaskResultStatus.APPROVED,
      }),
    ConflictException,
  );
});

test('members with result.review permission can review others, while members without it are rejected', () => {
  const reviewer = {
    ...member,
    userId: 'reviewer-1',
    permissions: ['result.review'],
  };
  assert.doesNotThrow(() =>
    assertReviewAllowed({
      status: TaskResultStatus.PENDING,
      submittedBy: 'owner-1',
      access: reviewer,
      decision: TaskResultDecision.APPROVED,
      reason: null,
      allowSelfApproval: false,
    }),
  );
  assert.throws(
    () =>
      assertReviewAllowed({
        status: TaskResultStatus.PENDING,
        submittedBy: 'reviewer-1',
        access: reviewer,
        decision: TaskResultDecision.APPROVED,
        reason: null,
        allowSelfApproval: false,
      }),
    ForbiddenException,
  );
  assert.throws(
    () =>
      assertReviewAllowed({
        status: TaskResultStatus.PENDING,
        submittedBy: 'owner-1',
        access: { ...member, permissions: ['result.submit'] },
        decision: TaskResultDecision.APPROVED,
        reason: null,
      }),
    ForbiddenException,
  );
});

test('WorkspaceClient.getEvidencePolicy preserves requireOwnerApproval and allowSelfApproval flags', async () => {
  const client = new WorkspaceClient({
    get: () =>
      of({
        data: {
          data: {
            mode: 'OPTIONAL',
            requireOwnerApproval: false,
            allowSelfApproval: true,
          },
        },
      }),
  });
  const policy = await client.getEvidencePolicy('project-1', 'Bearer test');
  assert.deepEqual(policy, {
    mode: 'OPTIONAL',
    supplementDeadlineHours: undefined,
    requireOwnerApproval: false,
    allowSelfApproval: true,
  });
});

test('approval under the before-approval policy needs every evidence approved', () => {
  assert.throws(
    () =>
      assertApprovalAllowed({
        policyMode: 'BEFORE_APPROVAL',
        blockedByTaskIds: [],
        evidenceStatuses: ['APPROVED', 'SUBMITTED'],
      }),
    ConflictException,
  );
  assert.doesNotThrow(() =>
    assertApprovalAllowed({
      policyMode: 'SUPPLEMENT_AFTER_APPROVAL',
      blockedByTaskIds: [],
      evidenceStatuses: [],
    }),
  );
});

test('review status and completion credit are saved in one task transaction', async () => {
  const result = {
    _id: 'result-1',
    id: 'result-1',
    status: TaskResultStatus.PENDING,
    submittedBy: 'member-1',
    evidencePolicy: 'OPTIONAL',
    evidence: [],
  };
  const session = {};
  const resultModel = {
    findOneAndUpdate: (_filter, update, options) => {
      assert.equal(options.session, session);
      assert.equal(update.$set.status, TaskResultStatus.APPROVED);
      return { exec: async () => ({ ...result, status: TaskResultStatus.APPROVED }) };
    },
  };
  const recordService = { getResult: async () => result, toResponse: (value) => value };
  const store = {
    transaction: async (_projectId, run) => run(session),
    get: async () => ({ _id: 'task-1', projectId: 'project-1', status: 'REVIEW' }),
    blockedBy: async () => [],
    change: async (_project, _task, change, currentSession) => {
      assert.equal(currentSession, session);
      assert.equal(change.action, 'RESULT_APPROVED');
      assert.equal(change.fields.completedByUserId, 'member-1');
      assert.equal(change.fields.columnId, 'done');
      return { ..._task, ...change.fields };
    },
  };
  const kanban = {
    forStatus: async (_project, status, currentSession) => {
      assert.equal(status, 'DONE');
      assert.equal(currentSession, session);
      return { columnId: 'done', position: 1024 };
    },
  };
  const service = new TaskResultReviewService(resultModel, recordService, store, { findByIds: async () => [] }, kanban);

  const reviewed = await service.review(
    'project-1', 'task-1', 'result-1', { decision: TaskResultDecision.APPROVED }, owner,
  );
  assert.equal(reviewed.status, TaskResultStatus.APPROVED);
  assert.equal(reviewed.task.columnId, 'done');
});

test('TaskResultReviewService reads allowSelfApproval from workspace policy for owner self-review', async () => {
  const makeService = (allowSelfApproval) => {
    const result = {
      _id: 'result-self',
      id: 'result-self',
      status: TaskResultStatus.PENDING,
      submittedBy: 'owner-1',
      evidencePolicy: 'OPTIONAL',
      evidence: [],
    };
    const resultModel = {
      findOneAndUpdate: () => ({
        exec: async () => ({ ...result, status: TaskResultStatus.APPROVED }),
      }),
    };
    const recordService = { getResult: async () => result, toResponse: (value) => value };
    const store = {
      transaction: async (_projectId, run) => run({}),
      get: async () => ({ _id: 'task-1', projectId: 'project-1', status: 'REVIEW' }),
      blockedBy: async () => [],
      change: async (_project, task, change) => ({ ...task, ...change.fields }),
    };
    const kanban = { forStatus: async () => ({ columnId: 'done', position: 1024 }) };
    const workspaceClient = {
      getEvidencePolicy: async (projectId, auth) => {
        assert.equal(projectId, 'project-1');
        assert.equal(auth, 'Bearer test');
        return { mode: 'OPTIONAL', requireOwnerApproval: true, allowSelfApproval };
      },
    };
    return new TaskResultReviewService(
      resultModel,
      recordService,
      store,
      { findByIds: async () => [] },
      kanban,
      undefined,
      workspaceClient,
    );
  };

  await assert.rejects(
    makeService(false).review(
      'project-1', 'task-1', 'result-self', { decision: TaskResultDecision.APPROVED }, owner,
    ),
    ForbiddenException,
  );

  const approved = await makeService(true).review(
    'project-1', 'task-1', 'result-self', { decision: TaskResultDecision.APPROVED }, owner,
  );
  assert.equal(approved.status, TaskResultStatus.APPROVED);
});
