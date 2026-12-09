const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ConflictException,
  ForbiddenException,
} = require('@nestjs/common');
const {
  EvidenceReviewDecision,
} = require('../../dist/modules/requirements-evidence/dtos/evidence-review.dto');
const {
  EvidenceStatus,
  EvidenceType,
} = require('../../dist/modules/requirements-evidence/schemas/evidence.schema');
const {
  ProjectRole,
} = require('../../dist/common/access/project-access.types');
const {
  EvidenceLifecycleService,
} = require('../../dist/modules/requirements-evidence/services/evidence-lifecycle.service');
const {
  EvidenceRecordService,
} = require('../../dist/modules/requirements-evidence/services/evidence-record.service');
const {
  RequirementEvidenceService,
} = require('../../dist/modules/requirements-evidence/services/requirement-evidence.service');

function createEvidence(overrides = {}) {
  return {
    id: 'evidence-1',
    projectId: 'project-1',
    taskId: null,
    requirementIds: [],
    title: 'Evidence',
    description: '',
    type: EvidenceType.LINK,
    url: 'https://example.test/evidence',
    storageKey: null,
    originalName: null,
    mimeType: null,
    sizeBytes: null,
    createdBy: 'member-1',
    status: EvidenceStatus.SUBMITTED,
    reviewComment: null,
    reviewedBy: null,
    reviewedAt: null,
    replacementOf: null,
    replacedBy: null,
    version: 1,
    history: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    save: async function save() {
      return this;
    },
    ...overrides,
  };
}

function makeEvidenceRecordService(evidence) {
  const evidenceModel = {
    findOne: () => ({ exec: async () => evidence }),
  };
  return new EvidenceRecordService(evidenceModel);
}

function makeLifecycleService(evidence) {
  return new EvidenceLifecycleService(
    makeEvidenceRecordService(evidence),
    {},
  );
}

const ownerAccess = {
  userId: 'owner-1',
  role: ProjectRole.OWNER,
  authorization: 'Bearer test-token',
};

const taskStore = {
  transaction: async (_projectId, run) => run({}),
  get: async () => ({ _id: 'task-1', status: 'TODO' }),
  change: async () => undefined,
};

test('only an Owner can approve submitted evidence', async () => {
  const evidence = createEvidence();
  const service = makeLifecycleService(evidence);

  await assert.rejects(
    service.review('project-1', 'evidence-1', {
      decision: EvidenceReviewDecision.APPROVED,
    }, {
      ...ownerAccess,
      role: ProjectRole.MEMBER,
    }),
    ForbiddenException,
  );

  await service.review('project-1', 'evidence-1', {
    decision: EvidenceReviewDecision.APPROVED,
  }, ownerAccess);

  assert.equal(evidence.status, EvidenceStatus.APPROVED);
  assert.equal(evidence.reviewedBy, ownerAccess.userId);
  assert.ok(evidence.reviewedAt instanceof Date);
});

test('approved evidence cannot be edited in place', async () => {
  const evidence = createEvidence({
    status: EvidenceStatus.APPROVED,
    createdBy: ownerAccess.userId,
  });
  const service = makeLifecycleService(evidence);

  await assert.rejects(
    service.update(
      'project-1',
      'evidence-1',
      { title: 'Changed' },
      undefined,
      ownerAccess,
    ),
    ConflictException,
  );
});

test('linking evidence stores the project-scoped relationship without accepting the requirement', async () => {
  const evidence = createEvidence();
  let acceptanceCalled = false;
  const projectResourceService = {
    assertRequirementInProject: async () => undefined,
    acceptRequirement: async () => {
      acceptanceCalled = true;
    },
  };
  const linkModel = {
    create: async () => [{ id: 'link-1' }],
  };
  const service = new RequirementEvidenceService(
    linkModel,
    projectResourceService,
    makeEvidenceRecordService(evidence),
    taskStore,
  );

  await service.linkRequirementTaskEvidence(
    'project-1',
    'requirement-1',
    { taskId: 'task-1', evidenceId: 'evidence-1' },
    { ...ownerAccess, role: ProjectRole.MEMBER },
  );

  assert.equal(evidence.taskId, 'task-1');
  assert.deepEqual(evidence.requirementIds, ['requirement-1']);
  assert.equal(acceptanceCalled, false);
});

test('duplicate requirement-task-evidence links return conflict', async () => {
  const evidence = createEvidence();
  const linkModel = {
    create: async () => {
      throw { code: 11000 };
    },
  };
  const service = new RequirementEvidenceService(
    linkModel,
    {
      assertRequirementInProject: async () => undefined,
    },
    makeEvidenceRecordService(evidence),
    taskStore,
  );

  await assert.rejects(
    service.linkRequirementTaskEvidence(
      'project-1',
      'requirement-1',
      { taskId: 'task-1', evidenceId: 'evidence-1' },
      { ...ownerAccess, role: ProjectRole.MEMBER },
    ),
    ConflictException,
  );
});
