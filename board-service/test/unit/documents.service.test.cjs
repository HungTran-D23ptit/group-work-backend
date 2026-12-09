const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ConflictException,
  ForbiddenException,
} = require('@nestjs/common');
const {
  ProjectRole,
} = require('../../dist/common/access/project-access.types');
const {
  DocumentRecordService,
} = require('../../dist/modules/documents/services/document-record.service');
const {
  DocumentManagementService,
} = require('../../dist/modules/documents/services/document-management.service');

const member = {
  userId: 'member-1',
  userName: null,
  role: ProjectRole.MEMBER,
  authorization: 'Bearer test',
};

function createDocument(overrides = {}) {
  return {
    id: 'document-1',
    projectId: 'project-1',
    title: 'Design',
    description: '',
    tags: [],
    originalName: 'design.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 100,
    storageKey: '11111111-1111-1111-1111-111111111111.pdf',
    uploadedBy: 'member-1',
    version: 1,
    history: [],
    deletedAt: null,
    deletedBy: null,
    saved: 0,
    save: async function save() {
      this.saved += 1;
      return this;
    },
    ...overrides,
  };
}

function makeService(document, { activeReferences = 0, anyReferences = 0 } = {}) {
  const removed = [];
  const recordService = new DocumentRecordService({
    findOne: () => ({ exec: async () => document }),
  });
  const fileStorage = {
    save: async () => {
      throw new Error('file should not be stored');
    },
    remove: async (_bucket, storageKey) => {
      removed.push(storageKey);
    },
  };
  const evidenceRecordService = {
    countDocumentReferences: async (_projectId, _documentId, statuses) =>
      statuses ? activeReferences : anyReferences,
  };
  const service = new DocumentManagementService(
    recordService,
    fileStorage,
    evidenceRecordService,
    {},
  );
  return { service, removed };
}

test('a member cannot edit a document uploaded by someone else', async () => {
  const { service } = makeService(createDocument({ uploadedBy: 'member-2' }));
  await assert.rejects(
    service.update('project-1', 'document-1', { title: 'New' }, undefined, member),
    ForbiddenException,
  );
});

test('an owner can edit any document and the old version is kept in history', async () => {
  const document = createDocument({ uploadedBy: 'member-2' });
  const { service } = makeService(document);
  const response = await service.update(
    'project-1',
    'document-1',
    { title: 'Design v2' },
    undefined,
    { ...member, userId: 'owner-1', role: ProjectRole.OWNER },
  );
  assert.equal(response.title, 'Design v2');
  assert.equal(response.version, 2);
  assert.equal(response.history[0].title, 'Design');
});

test('a file used by active evidence cannot be replaced', async () => {
  const { service } = makeService(createDocument(), { activeReferences: 1 });
  await assert.rejects(
    service.update(
      'project-1',
      'document-1',
      {},
      { originalname: 'new.pdf', mimetype: 'application/pdf', size: 1 },
      member,
    ),
    ConflictException,
  );
});

test('a document used by active evidence cannot be deleted', async () => {
  const document = createDocument();
  const { service, removed } = makeService(document, {
    activeReferences: 1,
    anyReferences: 1,
  });
  await assert.rejects(
    service.remove('project-1', 'document-1', member),
    ConflictException,
  );
  assert.equal(document.deletedAt, null);
  assert.deepEqual(removed, []);
});

test('a document never used as evidence is soft-deleted and its files removed', async () => {
  const document = createDocument();
  const { service, removed } = makeService(document);
  await service.remove('project-1', 'document-1', member);
  assert.ok(document.deletedAt instanceof Date);
  assert.equal(document.deletedBy, 'member-1');
  assert.deepEqual(removed, [document.storageKey]);
});

test('files once used as evidence are kept on disk after deletion', async () => {
  const document = createDocument();
  const { service, removed } = makeService(document, { anyReferences: 2 });
  await service.remove('project-1', 'document-1', member);
  assert.ok(document.deletedAt instanceof Date);
  assert.deepEqual(removed, []);
});
