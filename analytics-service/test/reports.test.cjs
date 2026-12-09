const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { ReportsController } = require('../dist/modules/reports/controllers/reports.controller');
const { ReportsService } = require('../dist/modules/reports/services/reports.service');
const { ReportsRepository } = require('../dist/modules/reports/repositories/reports.repository');
const {
  ReportsMigrationService,
  planLegacyReportMigration,
  buildCollisionFreeReportBulkOps,
} = require('../dist/modules/reports/services/reports-migration.service');
const {
  ReportSchema,
  REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
} = require('../dist/modules/reports/schemas/report.schema');
const { ReportSeriesSchema } = require('../dist/modules/reports/schemas/report-series.schema');
const { xlsxText } = require('./helpers/xlsx-text.cjs');

const user = { id: 'u', accountRole: 'USER' };
const reportId = '507f1f77bcf86cd799439011';
const secondReportId = '507f1f77bcf86cd799439012';
const sampleOverview = {
  total: 1,
  done: 1,
  completionRate: 100,
  inProgress: 0,
  overdueUnsubmitted: 0,
  byStatus: { BACKLOG: 0, TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 1 },
  scoredTaskCount: 1,
  missingApprovedSubmissionCount: 0,
  approvedTaskAverage: 10,
  computedAt: '2026-11-28T00:00:00.000Z',
};
const record = {
  _id: reportId,
  projectId: 'p',
  seriesId: 'series-1',
  version: 1,
  previousReportId: null,
  type: 'PERSONAL',
  subjectUserId: 'u',
  title: 'Report',
  status: 'PUBLISHED',
  createdBy: 'u',
  snapshot: {
    scope: 'ALL',
    dataSource: 'BOARD',
    overview: sampleOverview,
    tasks: [{ id: 't1', assigneeId: 'u', status: 'DONE', dueAt: '2026-11-20T10:00:00Z' }],
  },
  auditEvents: [],
  revision: 1,
  ownerComment: '',
  aiStatus: 'PENDING',
  lastRefreshedAt: null,
  viewerGrants: [],
};

function makeController(role, report = record, repoOverrides = {}) {
  const repository = {
    findByIdInProject: async () => report,
    findPaged: async () => ({ items: report ? [report] : [], total: report ? 1 : 0 }),
    findLatestVersionInSeries: async () => (report ? report.version || 1 : 0),
    findSeriesInProject: async () => (report ? [report] : []),
    create: async (input) => ({
      _id: reportId,
      ...input,
      status: 'DRAFT',
      revision: 1,
      auditEvents: input.auditEvents || [],
      ownerComment: '',
      aiStatus: 'PENDING',
      lastRefreshedAt: null,
      viewerGrants: [],
    }),
    updateDraftByRevision: async () => ({ _id: reportId, revision: 2 }),
    refreshDraftByRevision: async ({ snapshot, revision }) => ({
      ...report,
      snapshot,
      revision: revision + 1,
      aiStatus: 'PENDING',
    }),
    deleteDraftByRevision: async () => true,
    ...repoOverrides,
  };
  const access = {
    resolve: async () => ({
      mode: 'integrated',
      permissions:
        role === 'Member'
          ? ['report.read.own', 'report.read.project']
          : ['report.read.shared', 'report.read.project'],
    }),
    require: async () => ({ mode: 'integrated', permissions: ['report.create', 'report.update', 'report.delete'] }),
  };
  const source = { tasks: async () => [] };
  const service = new ReportsService(repository, access, source);
  return new ReportsController(service);
}

test('Member can read own published report, not others or drafts', async () => {
  assert.equal((await makeController('Member').detail('p', reportId, user)).subjectUserId, 'u');
  await assert.rejects(
    () => makeController('Member', { ...record, subjectUserId: 'other' }).detail('p', reportId, user),
    (e) => e.status === 404,
  );
  await assert.rejects(
    () => makeController('Member', { ...record, status: 'DRAFT' }).detail('p', reportId, user),
    (e) => e.status === 404,
  );
});

test('Viewer needs explicit grant and publication; grants cannot open drafts', async () => {
  await assert.rejects(() => makeController('Viewer').detail('p', reportId, user), (e) => e.status === 404);
  assert.equal(
    (await makeController('Viewer', { ...record, viewerGrants: ['u'] }).detail('p', reportId, user))._id,
    reportId,
  );
  await assert.rejects(
    () => makeController('Viewer', { ...record, status: 'DRAFT', viewerGrants: ['u'] }).detail('p', reportId, user),
    (e) => e.status === 404,
  );
});

test('public project response does not leak task-level assessments', async () => {
  const r = await makeController('Viewer', { ...record, type: 'PROJECT' }).detail('p', reportId, user);
  assert.equal(r.snapshot, undefined);
  assert.deepEqual(r.overview, sampleOverview);
});

test('creation checks permission before reading source, refuses missing data', async () => {
  let reads = 0;
  const source = {
    tasks: async () => {
      reads++;
      return [];
    },
  };
  const blockedService = new ReportsService(
    {},
    {
      require: async () => {
        throw new Error('denied');
      },
    },
    source,
  );
  const blocked = new ReportsController(blockedService);
  await assert.rejects(() =>
    blocked.create(
      'p',
      {
        type: 'PROJECT',
        title: 'Test',
        scope: { mode: 'DATE_RANGE', fromDate: '2026-11-25', toDate: '2026-11-25', dateBasis: 'CREATED_AT' },
      },
      user,
    ),
  );
  assert.equal(reads, 0);

  const allowedService = new ReportsService(
    {},
    { require: async () => ({ mode: 'integrated', permissions: ['report.create'] }) },
    source,
  );
  const allowed = new ReportsController(allowedService);
  await assert.rejects(
    () => allowed.create('p', { type: 'PROJECT', title: 'Test' }, user),
    (e) => e.status === 422,
  );
});

test('creation with DATE_RANGE preserves scope metadata and returns 422 when filtered result is empty', async () => {
  let createdInput = null;
  const service = new ReportsService(
    {
      create: async (input) => {
        createdInput = input;
        return { _id: reportId, ...input };
      },
    },
    { require: async () => ({ mode: 'integrated', permissions: ['report.create'] }) },
    {
      tasks: async () => [
        {
          id: 't-in-vn-day',
          assigneeId: 'u1',
          status: 'IN_PROGRESS',
          createdAt: '2026-11-24T17:30:00Z',
          dueAt: '2026-11-26T10:00:00Z',
        },
        {
          id: 't-outside-vn-day',
          assigneeId: 'u1',
          status: 'TODO',
          createdAt: '2026-11-24T16:30:00Z',
          dueAt: '2026-11-26T10:00:00Z',
        },
      ],
    },
  );

  await service.create(
    'p',
    {
      type: 'PROJECT',
      title: 'Scoped Report',
      scope: {
        mode: 'DATE_RANGE',
        fromDate: '2026-11-25',
        toDate: '2026-11-25',
        dateBasis: 'CREATED_AT',
        periodLabel: '  Đợt 1  ',
      },
    },
    user,
  );

  assert.equal(createdInput.version, 1);
  assert.equal(createdInput.previousReportId, null);
  assert.ok(createdInput.seriesId);
  assert.equal(createdInput.snapshot.scope, 'DATE_RANGE');
  assert.deepEqual(createdInput.snapshot.dateRange, {
    fromDate: '2026-11-25',
    toDate: '2026-11-25',
    dateBasis: 'CREATED_AT',
    timezone: 'Asia/Ho_Chi_Minh',
    periodLabel: 'Đợt 1',
  });
  assert.deepEqual(
    createdInput.snapshot.tasks.map((t) => t.id),
    ['t-in-vn-day'],
  );

  await assert.rejects(
    () =>
      service.create(
        'p',
        {
          type: 'PROJECT',
          title: 'Empty Range Report',
          scope: {
            mode: 'DATE_RANGE',
            fromDate: '2026-11-28',
            toDate: '2026-11-29',
            dateBasis: 'CREATED_AT',
          },
        },
        user,
      ),
    (e) => e.status === 422,
  );
});

test('creation fails closed with 503 when task source returns invalid record', async () => {
  const service = new ReportsService(
    {},
    { require: async () => ({ mode: 'integrated', permissions: ['report.create'] }) },
    { tasks: async () => [{ id: 'bad', assigneeId: 'u', status: 'UNKNOWN', dueAt: '2026-11-20T10:00:00Z' }] },
  );
  await assert.rejects(
    () => service.create('p', { type: 'PROJECT', title: 'Test' }, user),
    (e) => e.status === 503,
  );
});

test('refresh DRAFT updates snapshot atomically, increments revision without changing version, resets aiStatus, and preserves old snapshot on failure or stale revision', async () => {
  const store = new Map();
  let currentTasks = [
    { id: 't1', assigneeId: 'u1', status: 'TODO', dueAt: '2026-11-25T10:00:00Z' },
  ];

  const initialDoc = {
    _id: reportId,
    projectId: 'p',
    seriesId: 'series-refresh',
    version: 1,
    previousReportId: null,
    type: 'PROJECT',
    title: 'Draft v1',
    status: 'DRAFT',
    createdBy: 'u',
    snapshot: {
      scope: 'ALL',
      dataSource: 'BOARD',
      tasks: [...currentTasks],
      overview: sampleOverview,
    },
    auditEvents: [],
    revision: 1,
    ownerComment: 'Initial note',
    aiStatus: 'SUCCEEDED',
    lastRefreshedAt: null,
    viewerGrants: [],
  };
  store.set(reportId, structuredClone(initialDoc));

  const repo = {
    findByIdInProject: async (id, projectId) => {
      const d = store.get(id);
      return d && d.projectId === projectId ? structuredClone(d) : null;
    },
    refreshDraftByRevision: async ({ reportId: id, projectId, revision, actorId, snapshot, previousTaskCount, invalidatedAiStatus }) => {
      const d = store.get(id);
      if (!d || d.projectId !== projectId || d.status !== 'DRAFT' || d.revision !== revision) return null;
      d.snapshot = snapshot;
      d.revision += 1;
      d.aiStatus = 'PENDING';
      d.lastRefreshedAt = new Date();
      d.auditEvents.push({
        action: 'REFRESH_SNAPSHOT',
        actorId,
        at: d.lastRefreshedAt,
        revision,
        changes: { previousTaskCount, newTaskCount: snapshot.tasks.length, invalidatedAiStatus },
      });
      return structuredClone(d);
    },
  };
  const access = {
    resolve: async () => ({ mode: 'integrated', permissions: ['report.read.all', 'report.read.draft'] }),
    require: async () => ({ mode: 'integrated', permissions: ['report.update'] }),
  };
  const service = new ReportsService(repo, access, { tasks: async () => currentTasks });

  currentTasks = [
    { id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' },
    { id: 't2', assigneeId: 'u2', status: 'IN_PROGRESS', dueAt: '2026-11-26T10:00:00Z' },
  ];
  const beforeRefresh = await service.detail('p', reportId, user);
  assert.equal(beforeRefresh.snapshot.tasks.length, 1);

  await assert.rejects(() => service.refresh('p', reportId, { revision: 99 }, user), (e) => e.status === 409);
  assert.equal(store.get(reportId).snapshot.tasks.length, 1);

  const brokenSourceService = new ReportsService(repo, access, {
    tasks: async () => {
      throw new Error('upstream down');
    },
  });
  await assert.rejects(() => brokenSourceService.refresh('p', reportId, { revision: 1 }, user));
  assert.equal(store.get(reportId).snapshot.tasks.length, 1);
  assert.equal(store.get(reportId).aiStatus, 'SUCCEEDED');

  const refreshed = await service.refresh('p', reportId, { revision: 1 }, user);
  assert.equal(refreshed.version, 1);
  assert.equal(refreshed.revision, 2);
  assert.equal(refreshed.aiStatus, 'PENDING');
  assert.equal(refreshed.snapshot.tasks.length, 2);
  assert.equal(refreshed.auditEvents[0].action, 'REFRESH_SNAPSHOT');
  assert.equal(refreshed.auditEvents[0].changes.invalidatedAiStatus, 'SUCCEEDED');

  store.get(reportId).status = 'FINALIZED';
  await assert.rejects(() => service.refresh('p', reportId, { revision: 2 }, user), (e) => e.status === 409);
});

test('createVersion creates separate DRAFT v2 without mutating v1, strips viewerGrants/aiStatus, handles duplicate version conflicts, and filters version history by permission', async () => {
  const v1 = {
    _id: reportId,
    projectId: 'p',
    seriesId: 'series-ver',
    version: 1,
    previousReportId: null,
    type: 'PERSONAL',
    subjectUserId: 'member-target',
    title: 'Personal Eval',
    status: 'PUBLISHED',
    createdBy: 'owner-1',
    snapshot: {
      scope: 'ALL',
      dataSource: 'BOARD',
      tasks: [{ id: 't1', assigneeId: 'member-target', status: 'DONE', dueAt: '2026-11-20T10:00:00Z' }],
      overview: sampleOverview,
    },
    auditEvents: [],
    revision: 3,
    ownerComment: 'Finalized v1 comment',
    aiStatus: 'SUCCEEDED',
    lastRefreshedAt: null,
    viewerGrants: ['viewer-1'],
  };

  const docs = new Map([[reportId, structuredClone(v1)]]);
  const liveTasks = [
    { id: 't1', assigneeId: 'member-target', status: 'DONE', dueAt: '2026-11-20T10:00:00Z' },
    { id: 't2', assigneeId: 'member-target', status: 'IN_REVIEW', dueAt: '2026-11-25T10:00:00Z' },
  ];

  const repo = {
    findByIdInProject: async (id, projectId) => {
      const d = docs.get(id);
      return d && d.projectId === projectId ? structuredClone(d) : null;
    },
    findLatestVersionInSeries: async (projectId, seriesId) => {
      let max = 0;
      for (const d of docs.values()) {
        if (d.projectId === projectId && d.seriesId === seriesId) max = Math.max(max, d.version);
      }
      return max;
    },
    findSeriesInProject: async (projectId, seriesId) =>
      [...docs.values()]
        .filter((d) => d.projectId === projectId && d.seriesId === seriesId)
        .sort((a, b) => b.version - a.version),
    create: async (input) => {
      for (const existing of docs.values()) {
        if (
          existing.projectId === input.projectId &&
          existing.seriesId === input.seriesId &&
          existing.version === input.version
        ) {
          const dupErr = new Error('E11000 duplicate key');
          dupErr.code = 11000;
          throw dupErr;
        }
      }
      const created = {
        _id: secondReportId,
        ...input,
        status: 'DRAFT',
        revision: 1,
        ownerComment: '',
        aiStatus: 'PENDING',
        lastRefreshedAt: null,
        viewerGrants: [],
      };
      docs.set(secondReportId, structuredClone(created));
      return created;
    },
  };

  const ownerAccess = {
    resolve: async () => ({ mode: 'integrated', permissions: ['report.read.all', 'report.read.draft'] }),
    require: async () => ({ mode: 'integrated', permissions: ['report.create', 'report.read.all', 'report.read.draft'] }),
  };
  const ownerService = new ReportsService(repo, ownerAccess, { tasks: async () => liveTasks });

  const v2 = await ownerService.createVersion('p', reportId, { expectedLatestVersion: 1 }, { id: 'owner-1', accountRole: 'USER' });
  assert.equal(v2.seriesId, 'series-ver');
  assert.equal(v2.version, 2);
  assert.equal(v2.previousReportId, reportId);
  assert.equal(v2.status, 'DRAFT');
  assert.equal(v2.revision, 1);
  assert.equal(v2.aiStatus, 'PENDING');
  assert.deepEqual(v2.viewerGrants, []);
  assert.equal(v2.snapshot.tasks.length, 2);

  const storedV1 = docs.get(reportId);
  assert.equal(storedV1.status, 'PUBLISHED');
  assert.equal(storedV1.revision, 3);
  assert.equal(storedV1.snapshot.tasks.length, 1);
  assert.deepEqual(storedV1.viewerGrants, ['viewer-1']);
  assert.equal(storedV1.aiStatus, 'SUCCEEDED');

  await assert.rejects(
    () => ownerService.createVersion('p', reportId, { expectedLatestVersion: 1 }, { id: 'owner-1', accountRole: 'USER' }),
    (e) => e.status === 409,
  );

  await assert.rejects(
    () => ownerService.listVersions('other-project', reportId, { id: 'owner-1', accountRole: 'USER' }),
    (e) => e.status === 404,
  );

  const ownerHistory = await ownerService.listVersions('p', reportId, { id: 'owner-1', accountRole: 'USER' });
  assert.deepEqual(
    ownerHistory.items.map((i) => i.version),
    [2, 1],
  );

  const viewerService = new ReportsService(
    repo,
    { resolve: async () => ({ mode: 'integrated', permissions: ['report.read.shared'] }) },
    { tasks: async () => [] },
  );
  const viewerHistory = await viewerService.listVersions('p', reportId, { id: 'viewer-1', accountRole: 'USER' });
  assert.deepEqual(
    viewerHistory.items.map((i) => i.version),
    [1],
  );
});

test('ReportsRepository translates Mongo duplicate key error (11000) on concurrent version insert into 409 Conflict', async () => {
  const repo = new ReportsRepository({
    create: async () => {
      const err = new Error('E11000 duplicate key error collection: reports index: projectId_1_seriesId_1_version_1');
      err.code = 11000;
      throw err;
    },
  });
  await assert.rejects(
    () => repo.create({ projectId: 'p', seriesId: 's', version: 2, previousReportId: reportId, type: 'PROJECT', title: 'T', createdBy: 'u', snapshot: record.snapshot }),
    (e) => e.status === 409,
  );
});

test('update and delete enforce draft status and optimistic revision conflicts (409)', async () => {
  const conflictController = makeController('Member', record, {
    updateDraftByRevision: async () => null,
    deleteDraftByRevision: async () => false,
  });
  await assert.rejects(
    () => conflictController.update('p', reportId, { revision: 1, ownerComment: 'Updated' }, user),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () => conflictController.remove('p', reportId, { revision: 1 }, user),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () => conflictController.update('p', reportId, { revision: 1 }, user),
    (e) => e.status === 400,
  );
  await assert.rejects(
    () => conflictController.update('p', reportId, { revision: 1, title: '   ' }, user),
    (e) => e.status === 400,
  );
});

test('repository queries enforce projectId + DRAFT + revision atomically and block deleting referenced source drafts', async () => {
  let capturedUpdateFilter = null;
  let capturedRefreshFilter = null;
  let capturedDeleteFilter = null;
  let childLookupResult = null;
  const fakeModel = {
    findOne: (filter) => ({
      select: () => ({
        lean: async () => {
          if ('previousReportId' in filter) {
            return childLookupResult;
          }
          return {
            _id: reportId,
            projectId: 'demo-analytics',
            seriesId: 'series-1',
            version: 2,
            status: 'DRAFT',
            revision: 2,
            previousReportId: '507f1f77bcf86cd799439001',
          };
        },
      }),
    }),
    findOneAndUpdate: (filter, update) => {
      if (update.$set && update.$set.snapshot) {
        capturedRefreshFilter = filter;
        return { lean: async () => ({ _id: reportId, revision: 2, aiStatus: 'PENDING' }) };
      }
      capturedUpdateFilter = filter;
      return { lean: async () => ({ _id: reportId, revision: 2 }) };
    },
    findOneAndDelete: (filter) => {
      capturedDeleteFilter = filter;
      return {
        lean: async () => ({
          _id: reportId,
          projectId: 'demo-analytics',
          seriesId: 'series-1',
          version: 2,
          previousReportId: '507f1f77bcf86cd799439001',
        }),
      };
    },
    find: () => ({
      select: () => ({
        sort: () => ({
          lean: async () => [],
        }),
      }),
    }),
  };
  const seriesState = {
    projectId: 'demo-analytics',
    seriesId: 'series-1',
    lastVersion: 2,
    activeLinks: [],
    deletedReportIds: [],
  };
  const fakeSeriesModel = {
    updateOne: async (_filter, update) => {
      if (update.$max && typeof update.$max.lastVersion === 'number') {
        seriesState.lastVersion = Math.max(seriesState.lastVersion, update.$max.lastVersion);
      }
      return { acknowledged: true };
    },
    findOneAndUpdate: () => ({
      lean: async () => ({ ...seriesState }),
    }),
  };
  const repo = new ReportsRepository(fakeModel, fakeSeriesModel);
  const updated = await repo.updateDraftByRevision({
    reportId,
    projectId: 'demo-analytics',
    revision: 1,
    actorId: 'u',
    changes: { ownerComment: 'ok' },
  });
  assert.deepEqual(capturedUpdateFilter, {
    _id: reportId,
    projectId: 'demo-analytics',
    status: 'DRAFT',
    revision: 1,
  });
  assert.equal(updated.revision, 2);

  const refreshed = await repo.refreshDraftByRevision({
    reportId,
    projectId: 'demo-analytics',
    revision: 2,
    actorId: 'u',
    snapshot: record.snapshot,
    previousTaskCount: 1,
    invalidatedAiStatus: 'SUCCEEDED',
  });
  assert.deepEqual(capturedRefreshFilter, {
    _id: reportId,
    projectId: 'demo-analytics',
    status: 'DRAFT',
    revision: 2,
  });
  assert.equal(refreshed.aiStatus, 'PENDING');

  childLookupResult = { _id: secondReportId, status: 'DRAFT' };
  await assert.rejects(
    () =>
      repo.deleteDraftByRevision({
        reportId,
        projectId: 'demo-analytics',
        revision: 2,
      }),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );
  assert.equal(capturedDeleteFilter, null);

  childLookupResult = null;
  const deleted = await repo.deleteDraftByRevision({
    reportId,
    projectId: 'demo-analytics',
    revision: 2,
  });
  assert.deepEqual(capturedDeleteFilter, {
    _id: reportId,
    projectId: 'demo-analytics',
    status: 'DRAFT',
    revision: 2,
  });
  assert.equal(deleted, true);
});

function createStatefulModels(hooks = {}) {
  const reports = new Map();
  const series = new Map();
  let idSeq = 0;

  const nextObjectId = () => {
    idSeq += 1;
    return `507f1f77bcf86cd799439${String(idSeq).padStart(3, '0')}`;
  };

  const seriesKey = (projectId, seriesId) => `${projectId}::${seriesId}`;

  const matchesFilter = (doc, filter) => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '_id') {
        if (String(doc._id) !== String(v)) return false;
      } else if (v && typeof v === 'object' && '$ne' in v) {
        if (doc[k] === v.$ne) return false;
      } else if (doc[k] !== v) {
        return false;
      }
    }
    return true;
  };

  const matchesSeriesFilter = (doc, filter) => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === 'projectId' || k === 'seriesId' || k === 'lastVersion') {
        if (doc[k] !== v) return false;
      } else if (k === 'deletedReportIds' && v && typeof v === 'object' && '$ne' in v) {
        if ((doc.deletedReportIds || []).includes(v.$ne)) return false;
      } else if (k === 'pendingDeletes.reportId' && v && typeof v === 'object' && '$ne' in v) {
        if ((doc.pendingDeletes || []).some((pd) => pd.reportId === v.$ne)) return false;
      } else if (k === 'activeLinks.parentReportId' && v && typeof v === 'object' && '$ne' in v) {
        if ((doc.activeLinks || []).some((l) => l.parentReportId === v.$ne)) return false;
      } else if (k === 'activeLinks.childReportId' && v && typeof v === 'object' && '$ne' in v) {
        if ((doc.activeLinks || []).some((l) => l.childReportId === v.$ne)) return false;
      } else if (k === 'activeLinks.linkId') {
        if (!(doc.activeLinks || []).some((l) => l.linkId === v)) return false;
      }
    }
    return true;
  };

  const applySeriesUpdate = (doc, filter, update) => {
    doc.activeLinks = doc.activeLinks || [];
    doc.pendingDeletes = doc.pendingDeletes || [];
    doc.deletedReportIds = doc.deletedReportIds || [];

    if (update.$max && typeof update.$max.lastVersion === 'number') {
      doc.lastVersion = Math.max(doc.lastVersion, update.$max.lastVersion);
    }
    if (update.$inc && typeof update.$inc.lastVersion === 'number') {
      doc.lastVersion += update.$inc.lastVersion;
    }
    if (update.$push) {
      if (update.$push.activeLinks) {
        doc.activeLinks.push(structuredClone(update.$push.activeLinks));
      }
      if (update.$push.pendingDeletes) {
        doc.pendingDeletes.push(structuredClone(update.$push.pendingDeletes));
      }
    }
    if (update.$addToSet) {
      if (update.$addToSet.deletedReportIds) {
        const val = update.$addToSet.deletedReportIds;
        if (!doc.deletedReportIds.includes(val)) {
          doc.deletedReportIds.push(val);
        }
      }
    }
    if (update.$pull) {
      if (update.$pull.deletedReportIds !== undefined) {
        doc.deletedReportIds = doc.deletedReportIds.filter(
          (id) => id !== update.$pull.deletedReportIds,
        );
      }
      if (update.$pull.pendingDeletes) {
        const cond = update.$pull.pendingDeletes;
        doc.pendingDeletes = doc.pendingDeletes.filter((pd) => {
          const matchesCond = Object.entries(cond).every(([ck, cv]) => (pd[ck] ?? null) === cv);
          return !matchesCond;
        });
      }
      if (update.$pull.activeLinks) {
        const cond = update.$pull.activeLinks;
        doc.activeLinks = doc.activeLinks.filter((link) => {
          const matchesCond = Object.entries(cond).every(([ck, cv]) => cv instanceof Date ? new Date(link[ck]).getTime() === cv.getTime() : (link[ck] ?? null) === cv);
          return !matchesCond;
        });
      }
    }
    if (update.$set) {
      for (const [setKey, setVal] of Object.entries(update.$set)) {
        if (setKey.startsWith('activeLinks.$.') && filter['activeLinks.linkId']) {
          const subField = setKey.slice('activeLinks.$.'.length);
          const targetLink = doc.activeLinks.find(
            (l) => l.linkId === filter['activeLinks.linkId'],
          );
          if (targetLink) {
            targetLink[subField] = structuredClone(setVal);
          }
        } else {
          doc[setKey] = structuredClone(setVal);
        }
      }
    }
  };

  const reportModel = {
    collection: {
      find: () => ({
        toArray: async () => [...reports.values()].map((d) => structuredClone(d)),
      }),
      bulkWrite: async (ops) => {
        for (const op of ops) {
          const target = reports.get(String(op.updateOne.filter._id));
          if (target && op.updateOne.update.$set) {
            Object.assign(target, structuredClone(op.updateOne.update.$set));
          }
        }
      },
      indexes: async () => [{ name: 'projectId_1_seriesId_1_version_1', unique: true }],
    },
    createIndexes: async () => {},
    async create(input) {
      if (hooks.beforeReportCreate) {
        await hooks.beforeReportCreate(input);
      }
      for (const existing of reports.values()) {
        if (
          existing.projectId === input.projectId &&
          existing.seriesId === input.seriesId &&
          existing.version === input.version
        ) {
          const err = new Error('E11000 duplicate key');
          err.code = 11000;
          throw err;
        }
      }
      const _id = nextObjectId();
      const now = new Date();
      const doc = {
        _id,
        ...structuredClone(input),
        status: 'DRAFT',
        auditEvents: structuredClone(input.auditEvents || []),
        revision: 1,
        ownerComment: '',
        aiStatus: 'PENDING',
        lastRefreshedAt: null,
        viewerGrants: [],
        createdAt: now,
        updatedAt: now,
      };
      reports.set(_id, doc);
      if (hooks.afterReportCreateInsert) {
        await hooks.afterReportCreateInsert(doc);
      }
      return { toObject: () => structuredClone(doc) };
    },
    async countDocuments(filter) {
      let count = 0;
      for (const doc of reports.values()) {
        if (matchesFilter(doc, filter)) count += 1;
      }
      return count;
    },
    findOne(filter) {
      const execute = async () => {
        if (hooks.onReportFindOne) {
          await hooks.onReportFindOne(filter);
        }
        const matched = [...reports.values()].filter((d) => matchesFilter(d, filter));
        return matched.length ? structuredClone(matched[0]) : null;
      };
      return {
        lean: async () => execute(),
        select: () => ({
          lean: async () => execute(),
          sort: (sortSpec) => ({
            lean: async () => {
              if (hooks.onReportFindOne) {
                await hooks.onReportFindOne(filter);
              }
              const matched = [...reports.values()].filter((d) => matchesFilter(d, filter));
              if (sortSpec && sortSpec.version === -1) {
                matched.sort((a, b) => (b.version || 0) - (a.version || 0));
              }
              return matched.length ? structuredClone(matched[0]) : null;
            },
          }),
        }),
      };
    },
    find(filter) {
      return {
        select: () => ({
          sort: (sortSpec) => ({
            lean: async () => {
              const matched = [...reports.values()]
                .filter((d) => matchesFilter(d, filter))
                .map((d) => structuredClone(d));
              if (sortSpec && sortSpec.version === 1) {
                matched.sort((a, b) => (a.version || 0) - (b.version || 0));
              } else if (sortSpec && sortSpec.version === -1) {
                matched.sort((a, b) => (b.version || 0) - (a.version || 0));
              }
              return matched;
            },
          }),
        }),
      };
    },
    findOneAndDelete(filter) {
      return {
        lean: async () => {
          if (hooks.beforeReportFindOneAndDelete) {
            await hooks.beforeReportFindOneAndDelete(filter);
          }
          for (const [id, doc] of reports.entries()) {
            if (matchesFilter(doc, filter)) {
              reports.delete(id);
              if (hooks.afterReportFindOneAndDeleteRemoved) {
                await hooks.afterReportFindOneAndDeleteRemoved(doc, filter);
              }
              return structuredClone(doc);
            }
          }
          return null;
        },
      };
    },
    findOneAndUpdate(filter, update) {
      return {
        lean: async () => {
          for (const doc of reports.values()) {
            if (matchesFilter(doc, filter)) {
              if (update.$set) Object.assign(doc, structuredClone(update.$set));
              if (update.$inc && typeof update.$inc.revision === 'number') {
                doc.revision += update.$inc.revision;
              }
              if (update.$push && update.$push.auditEvents) {
                doc.auditEvents.push(structuredClone(update.$push.auditEvents));
              }
              doc.updatedAt = new Date();
              return structuredClone(doc);
            }
          }
          return null;
        },
      };
    },
  };

  const seriesModel = {
    createIndexes: async () => {},
    collection: {
      find: () => ({
        toArray: async () => [...series.values()].map((d) => structuredClone(d)),
      }),
      bulkWrite: async (ops) => {
        for (const op of ops) {
          const { filter, update, upsert } = op.updateOne;
          const key = seriesKey(filter.projectId, filter.seriesId);
          let existing = series.get(key);
          if (!existing) {
            if (!upsert) continue;
            existing = {
              projectId: filter.projectId,
              seriesId: filter.seriesId,
              lastVersion: 0,
              activeLinks: [],
              pendingDeletes: [],
              deletedReportIds: [],
              ...(update.$setOnInsert ? structuredClone(update.$setOnInsert) : {}),
            };
            series.set(key, existing);
          } else if (!matchesSeriesFilter(existing, filter)) {
            continue;
          }
          applySeriesUpdate(existing, filter, update);
        }
      },
    },
    async updateOne(filter, update, opts = {}) {
      if (hooks.onSeriesUpdateOne) {
        await hooks.onSeriesUpdateOne(filter, update, opts);
      }
      const key = seriesKey(filter.projectId, filter.seriesId);
      let existing = series.get(key);
      if (!existing) {
        if (!opts.upsert) return { matchedCount: 0, modifiedCount: 0 };
        existing = {
          projectId: filter.projectId,
          seriesId: filter.seriesId,
          lastVersion: 0,
          activeLinks: [],
          pendingDeletes: [],
          deletedReportIds: [],
          ...(update.$setOnInsert ? structuredClone(update.$setOnInsert) : {}),
        };
        series.set(key, existing);
      } else if (!matchesSeriesFilter(existing, filter)) {
        return { matchedCount: 0, modifiedCount: 0 };
      }
      applySeriesUpdate(existing, filter, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    findOne(filter) {
      const key = seriesKey(filter.projectId, filter.seriesId);
      return {
        select: () => ({
          lean: async () => {
            const doc = series.get(key);
            return doc ? structuredClone(doc) : null;
          },
        }),
      };
    },
    findOneAndUpdate(filter, update) {
      return {
        lean: async () => {
          const key = seriesKey(filter.projectId, filter.seriesId);
          const doc = series.get(key);
          if (!doc || !matchesSeriesFilter(doc, filter)) return null;
          applySeriesUpdate(doc, filter, update);
          return structuredClone(doc);
        },
      };
    },
    async deleteOne(filter) {
      const key = seriesKey(filter.projectId, filter.seriesId);
      const doc = series.get(key);
      if (doc && (filter.lastVersion === undefined || doc.lastVersion === filter.lastVersion)) {
        series.delete(key);
        return { deletedCount: 1 };
      }
      return { deletedCount: 0 };
    },
  };

  return { reports, series, reportModel, seriesModel };
}

test('cannot delete any source draft referenced via previousReportId across DRAFT/FINALIZED/PUBLISHED children; leaf draft deletes cleanly without version reuse', async () => {
  const { reports, reportModel, seriesModel } = createStatefulModels();
  const repo = new ReportsRepository(reportModel, seriesModel);
  const access = {
    resolve: async () => ({
      mode: 'integrated',
      permissions: ['report.read.all', 'report.read.draft', 'report.create'],
    }),
    require: async () => ({
      mode: 'integrated',
      permissions: ['report.create', 'report.read.all', 'report.read.draft', 'report.update', 'report.delete'],
    }),
  };
  const source = {
    tasks: async () => [
      { id: 't1', assigneeId: 'u', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' },
    ],
  };
  const service = new ReportsService(repo, access, source);

  const v1 = await service.create('p', { type: 'PROJECT', title: 'Series Draft' }, user);
  const frozenV1BeforeChild = new Date('2026-11-25T09:00:00.000Z');
  await service.update('p', String(v1._id), { revision: 1, ownerComment: 'Draft note' }, user);
  reports.get(String(v1._id)).updatedAt = frozenV1BeforeChild;
  const v1Edited = await service.detail('p', String(v1._id), user);
  assert.equal(v1Edited.version, 1);
  assert.equal(v1Edited.revision, 2);

  const v2 = await service.createVersion('p', String(v1._id), { expectedLatestVersion: 1 }, user);
  assert.equal(v2.version, 2);
  assert.equal(v2.previousReportId, String(v1._id));
  assert.equal(reports.get(String(v1._id)).revision, 2);
  assert.equal(reports.get(String(v1._id)).updatedAt, frozenV1BeforeChild);
  assert.equal(reports.get(String(v1._id)).ownerComment, 'Draft note');

  await assert.rejects(
    () => service.remove('p', String(v1._id), 2, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );
  assert.equal(reports.has(String(v1._id)), true);

  reports.get(String(v2._id)).status = 'FINALIZED';
  await assert.rejects(
    () => service.remove('p', String(v1._id), 2, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );

  reports.get(String(v2._id)).status = 'PUBLISHED';
  await assert.rejects(
    () => service.remove('p', String(v1._id), 2, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );

  const v3 = await service.createVersion('p', String(v2._id), { expectedLatestVersion: 2 }, user);
  assert.equal(v3.version, 3);
  assert.equal(v3.previousReportId, String(v2._id));

  await assert.rejects(
    () => service.remove('p', String(v3._id), 99, user),
    (e) => e.status === 409,
  );
  assert.equal(reports.has(String(v3._id)), true);

  await service.remove('p', String(v3._id), 1, user);
  assert.equal(reports.has(String(v3._id)), false);

  const historyAfterLeafDelete = await service.listVersions('p', String(v1._id), user);
  assert.equal(historyAfterLeafDelete.latestVersion, 3);
  assert.deepEqual(
    historyAfterLeafDelete.items.map((i) => i.version),
    [2, 1],
  );

  const v4 = await service.createVersion('p', String(v2._id), { expectedLatestVersion: 3 }, user);
  assert.equal(v4.version, 4);
  assert.equal(v4.previousReportId, String(v2._id));

  const s2v1 = await service.create('p', { type: 'PROJECT', title: 'Series 2' }, user);
  const s2v2 = await service.createVersion('p', String(s2v1._id), { expectedLatestVersion: 1 }, user);
  await assert.rejects(
    () => service.remove('p', String(s2v1._id), 1, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );
  await service.remove('p', String(s2v2._id), 1, user);
  const delParentAfterChildGone = await service.remove('p', String(s2v1._id), 1, user);
  assert.equal(delParentAfterChildGone.deleted, true);
});

test('concurrent createVersion and delete on the same source draft never produce a link to a deleted report in either race direction', async () => {
  const hooks = {};
  const { reports, reportModel, seriesModel } = createStatefulModels(hooks);
  const repo = new ReportsRepository(reportModel, seriesModel);
  const access = {
    resolve: async () => ({
      mode: 'integrated',
      permissions: ['report.read.all', 'report.read.draft', 'report.create'],
    }),
    require: async () => ({
      mode: 'integrated',
      permissions: ['report.create', 'report.read.all', 'report.read.draft', 'report.delete'],
    }),
  };

  let snapshotBarrier = null;
  const source = {
    tasks: async () => {
      if (snapshotBarrier) {
        await snapshotBarrier();
      }
      return [{ id: 't1', assigneeId: 'u', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }];
    },
  };
  const service = new ReportsService(repo, access, source);

  const v1 = await service.create('p', { type: 'PROJECT', title: 'Concurrent Series' }, user);

  const concurrentCreated = await Promise.all([
    service.createVersion('p', String(v1._id), {}, user),
    service.createVersion('p', String(v1._id), {}, user),
    service.createVersion('p', String(v1._id), {}, user),
  ]);
  assert.deepEqual(
    concurrentCreated.map((d) => d.version).sort((a, b) => a - b),
    [2, 3, 4],
  );

  const settledExpected = await Promise.allSettled([
    service.createVersion('p', String(v1._id), { expectedLatestVersion: 4 }, user),
    service.createVersion('p', String(v1._id), { expectedLatestVersion: 4 }, user),
    service.createVersion('p', String(v1._id), { expectedLatestVersion: 4 }, user),
  ]);
  const fulfilled = settledExpected.filter((r) => r.status === 'fulfilled');
  const rejected = settledExpected.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(fulfilled[0].value.version, 5);
  assert.equal(rejected.length, 2);
  assert.ok(rejected.every((r) => r.reason.status === 409));

  const leafA = fulfilled[0].value;

  let releaseCreate;
  let notifyInCreate;
  const enteredCreate = new Promise((r) => {
    notifyInCreate = r;
  });
  hooks.beforeReportCreate = async (input) => {
    if (input.previousReportId === String(leafA._id)) {
      notifyInCreate();
      await new Promise((r) => {
        releaseCreate = r;
      });
    }
  };

  const creatingV6FromLeafA = service.createVersion('p', String(leafA._id), {}, user);
  await enteredCreate;

  await assert.rejects(
    () => service.remove('p', String(leafA._id), 1, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );
  assert.equal(reports.has(String(leafA._id)), true, 'Source leafA must NOT be deleted when createVersion reserved it');

  hooks.beforeReportCreate = null;
  releaseCreate();
  const v6 = await creatingV6FromLeafA;
  assert.equal(v6.version, 6);
  assert.equal(v6.previousReportId, String(leafA._id));
  assert.equal(reports.has(String(leafA._id)), true);

  let releaseSnapshot;
  let notifySnapshot;
  const enteredSnapshot = new Promise((r) => {
    notifySnapshot = r;
  });
  snapshotBarrier = () => {
    notifySnapshot();
    return new Promise((r) => {
      releaseSnapshot = r;
    });
  };

  let releasePhysicalDelete;
  let notifyBeforePhysicalDelete;
  const enteredBeforePhysicalDelete = new Promise((r) => {
    notifyBeforePhysicalDelete = r;
  });
  hooks.beforeReportFindOneAndDelete = async () => {
    notifyBeforePhysicalDelete();
    await new Promise((r) => {
      releasePhysicalDelete = r;
    });
  };

  const creatingFromDeletingV6 = service.createVersion('p', String(v6._id), {}, user);
  await enteredSnapshot;

  const deletingV6 = service.remove('p', String(v6._id), 1, user);
  await enteredBeforePhysicalDelete;

  snapshotBarrier = null;
  releaseSnapshot();

  await assert.rejects(
    () => creatingFromDeletingV6,
    (e) => e.status === 409,
  );

  hooks.beforeReportFindOneAndDelete = null;
  releasePhysicalDelete();
  const delV6Res = await deletingV6;
  assert.equal(delV6Res.deleted, true);
  assert.equal(reports.has(String(v6._id)), false);

  for (const doc of reports.values()) {
    assert.notEqual(doc.previousReportId, String(v6._id));
  }
});

test('ReportsMigrationService idempotently backfills legacy reports before unique index creation while preserving full data and lineage history', async () => {
  const seriesIndexDef = ReportSeriesSchema.indexes().find(
    ([fields, opts]) => fields.projectId === 1 && fields.seriesId === 1 && opts.unique === true,
  );
  assert.ok(seriesIndexDef, 'Expected unique compound index { projectId: 1, seriesId: 1 } on ReportSeriesSchema');

  const rootId = new mongoose.Types.ObjectId('6748e1a2b3c4d5e6f7a8b901');
  const midId = new mongoose.Types.ObjectId('6748e1a2b3c4d5e6f7a8b902');
  const leafId = new mongoose.Types.ObjectId('6748e1a2b3c4d5e6f7a8b903');
  const standaloneAId = new mongoose.Types.ObjectId('6748e1a2b3c4d5e6f7a8b904');
  const standaloneBId = new mongoose.Types.ObjectId('6748e1a2b3c4d5e6f7a8b905');
  const dupAId = new mongoose.Types.ObjectId('6748e1a2b3c4d5e6f7a8b906');
  const dupBId = new mongoose.Types.ObjectId('6748e1a2b3c4d5e6f7a8b907');

  const preservedTimestamp = new Date('2026-11-20T08:00:00.000Z');
  const rawDocs = [
    {
      _id: rootId,
      projectId: 'demo-analytics',
      type: 'PROJECT',
      title: 'Legacy Chain Root',
      status: 'PUBLISHED',
      createdBy: 'owner-1',
      ownerComment: 'Root comment preserved',
      revision: 3,
      auditEvents: [{ action: 'UPDATE_DRAFT', actorId: 'owner-1', at: preservedTimestamp, revision: 1, changes: { ownerComment: 'Root' } }],
      snapshot: { dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1' }], overview: sampleOverview },
      createdAt: new Date('2026-11-20T08:00:00.000Z'),
      updatedAt: preservedTimestamp,
    },
    {
      _id: midId,
      projectId: 'demo-analytics',
      previousReportId: rootId,
      type: 'PROJECT',
      title: 'Legacy Chain v2',
      status: 'PUBLISHED',
      createdBy: 'owner-1',
      ownerComment: 'Mid comment preserved',
      revision: 2,
      snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1' }, { id: 't2' }], overview: sampleOverview },
      createdAt: new Date('2026-11-21T08:00:00.000Z'),
      updatedAt: preservedTimestamp,
    },
    {
      _id: leafId,
      projectId: 'demo-analytics',
      previousReportId: midId.toHexString(),
      type: 'PROJECT',
      title: 'Legacy Chain v3',
      status: 'DRAFT',
      createdBy: 'owner-1',
      ownerComment: '',
      revision: 1,
      snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1' }], overview: sampleOverview },
      createdAt: new Date('2026-11-22T08:00:00.000Z'),
      updatedAt: preservedTimestamp,
    },
    {
      _id: standaloneAId,
      projectId: 'demo-analytics',
      type: 'PERSONAL',
      subjectUserId: 'demo-member-1',
      title: 'Standalone Legacy A',
      status: 'DRAFT',
      createdBy: 'owner-1',
      ownerComment: 'Personal A',
      snapshot: { dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1' }], overview: sampleOverview },
      createdAt: new Date('2026-11-23T08:00:00.000Z'),
      updatedAt: preservedTimestamp,
    },
    {
      _id: standaloneBId,
      projectId: 'demo-analytics',
      type: 'PERSONAL',
      subjectUserId: 'demo-member-2',
      title: 'Standalone Legacy B',
      status: 'DRAFT',
      createdBy: 'owner-1',
      ownerComment: 'Personal B',
      snapshot: { dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't2' }], overview: sampleOverview },
      createdAt: new Date('2026-11-24T08:00:00.000Z'),
      updatedAt: preservedTimestamp,
    },
    {
      _id: dupAId,
      projectId: 'demo-analytics',
      seriesId: 'dup-series',
      version: 1,
      previousReportId: null,
      type: 'PROJECT',
      title: 'Dup First',
      status: 'PUBLISHED',
      createdBy: 'owner-1',
      snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1' }], overview: sampleOverview },
      createdAt: new Date('2026-11-25T08:00:00.000Z'),
      updatedAt: preservedTimestamp,
    },
    {
      _id: dupBId,
      projectId: 'demo-analytics',
      seriesId: 'dup-series',
      version: 1,
      previousReportId: dupAId.toHexString(),
      type: 'PROJECT',
      title: 'Dup Second',
      status: 'DRAFT',
      createdBy: 'owner-1',
      snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1' }], overview: sampleOverview },
      createdAt: new Date('2026-11-25T09:00:00.000Z'),
      updatedAt: preservedTimestamp,
    },
  ];

  const seriesStore = new Map([
    [`demo-analytics::${standaloneAId.toHexString()}`, { projectId: 'demo-analytics', seriesId: standaloneAId.toHexString(), lastVersion: 5 }],
  ]);

  const callOrder = [];
  let reportUniqueIndexActive = false;

  const setNestedField = (target, dottedKey, value) => {
    const parts = dottedKey.split('.');
    let cur = target;
    for (let i = 0; i < parts.length - 1; i += 1) {
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  };

  const fakeReportModel = {
    collection: {
      find: () => ({
        toArray: async () =>
          rawDocs.map((d) => ({
            ...d,
            snapshot: d.snapshot ? { ...d.snapshot } : d.snapshot,
          })),
      }),
      bulkWrite: async (ops) => {
        callOrder.push('reports.bulkWrite');
        assert.equal(reportUniqueIndexActive, false, 'Migration bulkWrite MUST execute before unique index creation');
        let modifiedCount = 0;
        for (const op of ops) {
          const doc = rawDocs.find((d) => String(d._id) === String(op.updateOne.filter._id));
          assert.ok(doc);
          for (const [k, v] of Object.entries(op.updateOne.update.$set)) {
            setNestedField(doc, k, v);
          }
          modifiedCount += 1;
        }
        return { modifiedCount };
      },
      indexes: async () => [{ name: '_id_', key: { _id: 1 } }],
    },
    createIndexes: async () => {
      callOrder.push('reports.createIndexes');
      const seenKeys = new Set();
      for (const d of rawDocs) {
        assert.equal(typeof d.seriesId, 'string');
        assert.ok(d.seriesId.length > 0);
        assert.ok(Number.isInteger(d.version) && d.version >= 1);
        const tuple = `${d.projectId}::${d.seriesId}::${d.version}`;
        assert.equal(seenKeys.has(tuple), false, `Duplicate index key ${tuple} would fail createIndexes`);
        seenKeys.add(tuple);
      }
      reportUniqueIndexActive = true;
    },
  };

  const fakeSeriesModel = {
    createIndexes: async () => {
      callOrder.push('series.createIndexes');
    },
    collection: {
      bulkWrite: async (ops) => {
        const isLinkSync = ops.some((op) => op.updateOne.update.$push);
        callOrder.push(isLinkSync ? 'series.syncLinks' : 'series.bulkWrite');
        for (const op of ops) {
          const { projectId, seriesId } = op.updateOne.filter;
          const key = `${projectId}::${seriesId}`;
          const existing = seriesStore.get(key) || {
            projectId,
            seriesId,
            lastVersion: 0,
            activeLinks: [],
            deletedReportIds: [],
          };
          if (op.updateOne.update.$max && typeof op.updateOne.update.$max.lastVersion === 'number') {
            existing.lastVersion = Math.max(
              existing.lastVersion,
              op.updateOne.update.$max.lastVersion,
            );
          }
          if (op.updateOne.update.$push && op.updateOne.update.$push.activeLinks) {
            existing.activeLinks = existing.activeLinks || [];
            const incoming = op.updateOne.update.$push.activeLinks;
            if (!existing.activeLinks.some((l) => l.childReportId === incoming.childReportId)) {
              existing.activeLinks.push(incoming);
            }
          }
          seriesStore.set(key, existing);
        }
      },
    },
  };

  const migration = new ReportsMigrationService(fakeReportModel, fakeSeriesModel);

  const firstRun = await migration.migrateAndSyncIndexes();
  assert.equal(firstRun.scannedReportsCount, 7);
  assert.equal(firstRun.modifiedReportsCount, 6);
  assert.deepEqual(callOrder, [
    'series.createIndexes',
    'reports.bulkWrite',
    'series.bulkWrite',
    'series.syncLinks',
    'reports.createIndexes',
  ]);

  const migratedRoot = rawDocs.find((d) => d._id === rootId);
  const migratedMid = rawDocs.find((d) => d._id === midId);
  const migratedLeaf = rawDocs.find((d) => d._id === leafId);
  assert.equal(migratedRoot.seriesId, rootId.toHexString());
  assert.equal(migratedMid.seriesId, rootId.toHexString());
  assert.equal(migratedLeaf.seriesId, rootId.toHexString());
  assert.deepEqual([migratedRoot.version, migratedMid.version, migratedLeaf.version], [1, 2, 3]);
  assert.equal(migratedRoot.previousReportId, null);
  assert.equal(migratedMid.previousReportId, rootId.toHexString());
  assert.equal(migratedLeaf.previousReportId, midId.toHexString());
  assert.equal(migratedRoot.snapshot.scope, 'ALL');
  assert.equal(migratedRoot.ownerComment, 'Root comment preserved');
  assert.equal(migratedRoot.updatedAt, preservedTimestamp);
  assert.equal(migratedRoot.auditEvents.length, 1);
  assert.equal(rawDocs.length, 7);

  const migratedDupA = rawDocs.find((d) => d._id === dupAId);
  const migratedDupB = rawDocs.find((d) => d._id === dupBId);
  assert.deepEqual([migratedDupA.version, migratedDupB.version], [1, 2]);

  assert.equal(seriesStore.get(`demo-analytics::${rootId.toHexString()}`).lastVersion, 3);
  assert.equal(seriesStore.get(`demo-analytics::${standaloneAId.toHexString()}`).lastVersion, 5);
  assert.equal(seriesStore.get('demo-analytics::dup-series').lastVersion, 2);

  const secondRun = await migration.migrateAndSyncIndexes();
  assert.equal(secondRun.scannedReportsCount, 7);
  assert.equal(secondRun.modifiedReportsCount, 0);
  assert.equal(planLegacyReportMigration(rawDocs).reportPatches.length, 0);
});

test('planLegacyReportMigration regression: parent missing version + child version=1, partial multi-level chains, gaps, duplicates, and live unique index collision-free bulkWrite', async () => {
  const codexDocs = [
    {
      _id: '6748e1a2b3c4d5e6f7a8c001',
      projectId: 'p1',
      seriesId: 's-codex',
      previousReportId: null,
      createdAt: '2026-11-20T08:00:00.000Z',
      snapshot: { scope: 'ALL' },
    },
    {
      _id: '6748e1a2b3c4d5e6f7a8c002',
      projectId: 'p1',
      seriesId: 's-codex',
      version: 1,
      previousReportId: '6748e1a2b3c4d5e6f7a8c001',
      createdAt: '2026-11-21T08:00:00.000Z',
      snapshot: { scope: 'ALL' },
    },
  ];

  const applyOpsWithActiveUniqueIndex = (docs, patches) => {
    const ops = buildCollisionFreeReportBulkOps(docs, patches);
    const assertUniqueIndexInvariant = (stepLabel) => {
      const seen = new Set();
      for (const d of docs) {
        const key = JSON.stringify([d.projectId ?? null, d.seriesId ?? null, d.version ?? null]);
        assert.equal(
          seen.has(key),
          false,
          `E11000 intermediate duplicate key ${key} at ${stepLabel}`,
        );
        seen.add(key);
      }
    };
    assertUniqueIndexInvariant('initial');
    ops.forEach((op, idx) => {
      const target = docs.find((d) => String(d._id) === String(op.updateOne.filter._id));
      assert.ok(target);
      Object.assign(target, op.updateOne.update.$set);
      assertUniqueIndexInvariant(`op[${idx}]`);
    });
  };

  const codexPlan1 = planLegacyReportMigration(codexDocs);
  assert.equal(codexPlan1.reportPatches.length, 2);
  applyOpsWithActiveUniqueIndex(codexDocs, codexPlan1.reportPatches);
  assert.equal(codexDocs[0].version, 1, 'Parent must get version=1');
  assert.equal(codexDocs[1].version, 2, 'Child must be renumbered to version=2 (> parent)');

  const codexPlan2 = planLegacyReportMigration(codexDocs);
  assert.equal(codexPlan2.reportPatches.length, 0);

  const preservedChildDocs = [
    {
      _id: '6748e1a2b3c4d5e6f7a8c011',
      projectId: 'p1',
      seriesId: 's-keep-child',
      previousReportId: null,
      createdAt: '2026-11-20T08:00:00.000Z',
      snapshot: { scope: 'ALL' },
    },
    {
      _id: '6748e1a2b3c4d5e6f7a8c012',
      projectId: 'p1',
      seriesId: 's-keep-child',
      version: 4,
      previousReportId: '6748e1a2b3c4d5e6f7a8c011',
      createdAt: '2026-11-21T08:00:00.000Z',
      snapshot: { scope: 'ALL' },
    },
  ];
  const keepPlan1 = planLegacyReportMigration(preservedChildDocs);
  assert.equal(keepPlan1.reportPatches.length, 1);
  applyOpsWithActiveUniqueIndex(preservedChildDocs, keepPlan1.reportPatches);
  assert.deepEqual(
    preservedChildDocs.map((d) => d.version),
    [1, 4],
  );
  assert.equal(planLegacyReportMigration(preservedChildDocs).reportPatches.length, 0);

  const multiChainDocs = [
    {
      _id: 'm1',
      projectId: 'p1',
      seriesId: 's-multi',
      previousReportId: null,
      createdAt: '2026-11-20T01:00:00Z',
      snapshot: { scope: 'ALL' },
    },
    {
      _id: 'm2',
      projectId: 'p1',
      seriesId: 's-multi',
      version: 1,
      previousReportId: 'm1',
      createdAt: '2026-11-20T02:00:00Z',
      snapshot: { scope: 'ALL' },
    },
    {
      _id: 'm3',
      projectId: 'p1',
      seriesId: 's-multi',
      previousReportId: 'm2',
      createdAt: '2026-11-20T03:00:00Z',
      snapshot: { scope: 'ALL' },
    },
    {
      _id: 'm4',
      projectId: 'p1',
      seriesId: 's-multi',
      version: 6,
      previousReportId: 'm3',
      createdAt: '2026-11-20T04:00:00Z',
      snapshot: { scope: 'ALL' },
    },
    {
      _id: 'm5',
      projectId: 'p1',
      seriesId: 's-multi',
      version: 6,
      previousReportId: 'm4',
      createdAt: '2026-11-20T05:00:00Z',
      snapshot: { scope: 'ALL' },
    },
  ];
  const multiPlan1 = planLegacyReportMigration(multiChainDocs);
  for (const p of multiPlan1.reportPatches) {
    Object.assign(multiChainDocs.find((d) => d._id === p._id), p.set);
  }
  assert.deepEqual(
    multiChainDocs.map((d) => d.version),
    [1, 2, 3, 6, 7],
  );
  assert.equal(planLegacyReportMigration(multiChainDocs).reportPatches.length, 0);

  const invertedDocs = [
    {
      _id: 'inv-parent',
      projectId: 'p1',
      seriesId: 's-inv',
      version: 2,
      previousReportId: null,
      createdAt: '2026-11-20T01:00:00Z',
      snapshot: { scope: 'ALL' },
    },
    {
      _id: 'inv-child',
      projectId: 'p1',
      seriesId: 's-inv',
      version: 1,
      previousReportId: 'inv-parent',
      createdAt: '2026-11-20T02:00:00Z',
      snapshot: { scope: 'ALL' },
    },
  ];
  const invertedPlan1 = planLegacyReportMigration(invertedDocs);
  assert.equal(invertedPlan1.reportPatches.length, 1);
  applyOpsWithActiveUniqueIndex(invertedDocs, invertedPlan1.reportPatches);
  assert.deepEqual(
    invertedDocs.map((d) => d.version),
    [2, 3],
  );
  assert.equal(planLegacyReportMigration(invertedDocs).reportPatches.length, 0);

  const swapDocs = [
    {
      _id: 'swap-parent',
      projectId: 'p1',
      seriesId: 's-swap',
      version: 2,
      previousReportId: null,
      snapshot: { scope: 'ALL' },
    },
    {
      _id: 'swap-child',
      projectId: 'p1',
      seriesId: 's-swap',
      version: 1,
      previousReportId: 'swap-parent',
      snapshot: { scope: 'ALL' },
    },
  ];
  applyOpsWithActiveUniqueIndex(swapDocs, [
    { _id: 'swap-parent', set: { version: 1 } },
    { _id: 'swap-child', set: { version: 2 } },
  ]);
  assert.deepEqual(
    swapDocs.map((d) => d.version),
    [1, 2],
  );

  const gappedDocs = [
    { _id: 'g1', projectId: 'p1', seriesId: 's-gap', version: 1, previousReportId: null, snapshot: { scope: 'ALL' } },
    { _id: 'g2', projectId: 'p1', seriesId: 's-gap', version: 3, previousReportId: 'g1', snapshot: { scope: 'ALL' } },
    { _id: 'g3', projectId: 'p1', seriesId: 's-gap', version: 7, previousReportId: 'g2', snapshot: { scope: 'ALL' } },
  ];
  assert.equal(planLegacyReportMigration(gappedDocs).reportPatches.length, 0);
});

test('FINALIZED and PUBLISHED reports are strictly immutable and ancestor drafts referenced by them cannot be deleted', async () => {
  const { reports, reportModel, seriesModel } = createStatefulModels();
  const repo = new ReportsRepository(reportModel, seriesModel);
  const access = {
    resolve: async () => ({
      mode: 'integrated',
      permissions: ['report.read.all', 'report.read.draft', 'report.create'],
    }),
    require: async () => ({
      mode: 'integrated',
      permissions: ['report.create', 'report.read.all', 'report.read.draft', 'report.update', 'report.delete'],
    }),
  };
  const source = {
    tasks: async () => [{ id: 't1', assigneeId: 'u', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }],
  };
  const service = new ReportsService(repo, access, source);

  const v1 = await service.create('p', { type: 'PROJECT', title: 'Immutable Check' }, user);
  const v2 = await service.createVersion('p', String(v1._id), { expectedLatestVersion: 1 }, user);
  const v3 = await service.createVersion('p', String(v2._id), { expectedLatestVersion: 2 }, user);
  const v4 = await service.createVersion('p', String(v3._id), { expectedLatestVersion: 3 }, user);
  const v5 = await service.createVersion('p', String(v4._id), { expectedLatestVersion: 4 }, user);

  const frozenV1Time = new Date('2026-11-24T12:00:00.000Z');
  const frozenV2Time = new Date('2026-11-25T12:00:00.000Z');
  const frozenV4Time = new Date('2026-11-26T12:00:00.000Z');
  reports.get(String(v1._id)).updatedAt = frozenV1Time;

  reports.get(String(v2._id)).status = 'FINALIZED';
  reports.get(String(v2._id)).ownerComment = 'Locked finalized comment';
  reports.get(String(v2._id)).updatedAt = frozenV2Time;

  reports.get(String(v4._id)).status = 'PUBLISHED';
  reports.get(String(v4._id)).ownerComment = 'Locked published comment';
  reports.get(String(v4._id)).updatedAt = frozenV4Time;

  for (const locked of [v2, v4]) {
    const id = String(locked._id);
    await assert.rejects(() => service.update('p', id, { revision: 1, ownerComment: 'Mutate' }, user), (e) => e.status === 409);
    await assert.rejects(() => service.refresh('p', id, { revision: 1 }, user), (e) => e.status === 409);
    await assert.rejects(() => service.remove('p', id, 1, user), (e) => e.status === 409);
  }
  assert.equal(reports.get(String(v2._id)).ownerComment, 'Locked finalized comment');
  assert.equal(reports.get(String(v2._id)).updatedAt, frozenV2Time);
  assert.equal(reports.get(String(v4._id)).ownerComment, 'Locked published comment');
  assert.equal(reports.get(String(v4._id)).updatedAt, frozenV4Time);

  await assert.rejects(
    () => service.remove('p', String(v1._id), 1, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );
  await assert.rejects(
    () => service.remove('p', String(v3._id), 1, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );

  assert.equal(reports.get(String(v1._id)).updatedAt, frozenV1Time);
  assert.equal(reports.get(String(v2._id)).previousReportId, String(v1._id));
  assert.equal(reports.get(String(v2._id)).updatedAt, frozenV2Time);
  assert.equal(reports.get(String(v4._id)).previousReportId, String(v3._id));
  assert.equal(reports.get(String(v4._id)).updatedAt, frozenV4Time);

  await service.remove('p', String(v5._id), 1, user);
  assert.equal(reports.has(String(v5._id)), false);

  const v6 = await service.createVersion('p', String(v4._id), { expectedLatestVersion: 5 }, user);
  assert.equal(v6.version, 6);
  assert.equal(v6.status, 'DRAFT');
  assert.equal(reports.get(String(v4._id)).updatedAt, frozenV4Time);
});

test('ReportSchema strictly validates snapshot structure, DATE_RANGE invariants, and unique series version index', () => {
  const indexes = ReportSchema.indexes();
  const uniqueSeriesVersionIndex = indexes.find(
    ([fields, opts]) =>
      fields.projectId === 1 && fields.seriesId === 1 && fields.version === 1 && opts.unique === true,
  );
  assert.ok(uniqueSeriesVersionIndex, 'Expected unique compound index { projectId: 1, seriesId: 1, version: 1 }');

  const ReportModel =
    mongoose.models.ReportSchemaValidationTest || mongoose.model('ReportSchemaValidationTest', ReportSchema);
  const validDoc = new ReportModel({
    projectId: 'demo-analytics',
    type: 'PROJECT',
    title: 'Valid Snapshot',
    createdBy: 'u1',
    snapshot: {
      scope: 'DATE_RANGE',
      dateRange: {
        fromDate: '2026-11-25',
        toDate: '2026-11-27',
        dateBasis: 'APPROVED_AT',
        timezone: 'Asia/Ho_Chi_Minh',
        periodLabel: 'Sprint 1',
      },
      dataSource: 'DEVELOPMENT_FIXTURE',
      tasks: [
        {
          id: 'demo-task-1',
          assigneeId: 'demo-member-1',
          status: 'DONE',
          dueAt: '2026-11-25T10:00:00Z',
          approvedSubmission: {
            submittedAt: '2026-11-25T09:00:00Z',
            dueAt: '2026-11-25T10:00:00Z',
            approvedAt: '2026-11-25T14:30:00Z',
          },
        },
      ],
      overview: sampleOverview,
    },
  });
  assert.equal(validDoc.validateSync(), undefined);

  const missingRangeDoc = new ReportModel({
    projectId: 'demo-analytics',
    type: 'PROJECT',
    title: 'Missing Range Metadata',
    createdBy: 'u1',
    snapshot: {
      scope: 'DATE_RANGE',
      dataSource: 'DEVELOPMENT_FIXTURE',
      tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }],
      overview: sampleOverview,
    },
  });
  assert.ok(missingRangeDoc.validateSync());

  const invalidDoc = new ReportModel({
    projectId: 'demo-analytics',
    type: 'PROJECT',
    title: 'Invalid Snapshot',
    createdBy: 'u1',
    snapshot: {
      scope: 'ALL',
      dataSource: 'UNKNOWN_SOURCE',
      tasks: [{ id: 't1', assigneeId: 'u1', status: 'INVALID_STATUS', dueAt: '2026-11-25T10:00:00Z' }],
      overview: { total: -1 },
    },
  });
  const err = invalidDoc.validateSync();
  assert.ok(err);
  assert.ok(err.errors['snapshot.dataSource']);
  assert.ok(err.errors['snapshot.tasks.0.status']);
});

test('delete lock recovery (Codex reproduction): findOneAndDelete mid-step error reconciles actual state so retry and createVersion succeed without leaving stuck deletedReportIds', async () => {
  const hooks = {};
  const { reports, series, reportModel, seriesModel } = createStatefulModels(hooks);
  const repo = new ReportsRepository(reportModel, seriesModel, { lockLeaseMs: 10_000 });
  const access = {
    resolve: async () => ({
      mode: 'integrated',
      permissions: ['report.read.all', 'report.read.draft', 'report.create'],
    }),
    require: async () => ({
      mode: 'integrated',
      permissions: ['report.create', 'report.read.all', 'report.read.draft', 'report.delete'],
    }),
  };
  const source = {
    tasks: async () => [{ id: 't1', assigneeId: 'u', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }],
  };
  const service = new ReportsService(repo, access, source);

  const v1 = await service.create('p', { type: 'PROJECT', title: 'Delete Mid-Step Error' }, user);
  const v1Id = String(v1._id);

  let failDeleteOnce = true;
  hooks.beforeReportFindOneAndDelete = async () => {
    if (failDeleteOnce) {
      failDeleteOnce = false;
      throw new Error('Transient MongoDB write error during findOneAndDelete');
    }
  };

  await assert.rejects(
    () => service.remove('p', v1Id, 1, user),
    (e) => e.message.includes('Transient MongoDB write error'),
  );

  assert.equal(reports.has(v1Id), true);
  const seriesAfterErr = series.get(`p::${v1.seriesId}`);
  assert.deepEqual(seriesAfterErr.deletedReportIds, []);
  assert.deepEqual(seriesAfterErr.pendingDeletes, []);

  const retryDel = await service.remove('p', v1Id, 1, user);
  assert.equal(retryDel.deleted, true);
  assert.equal(reports.has(v1Id), false);
  assert.deepEqual(series.get(`p::${v1.seriesId}`).deletedReportIds, [v1Id]);

  const b1 = await service.create('p', { type: 'PROJECT', title: 'Surviving Source After Delete Error' }, user);
  const b1Id = String(b1._id);
  failDeleteOnce = true;
  await assert.rejects(
    () => service.remove('p', b1Id, 1, user),
    (e) => e.message.includes('Transient MongoDB write error'),
  );
  hooks.beforeReportFindOneAndDelete = null;

  const b2 = await service.createVersion('p', b1Id, { expectedLatestVersion: 1 }, user);
  assert.equal(b2.version, 2);
  assert.equal(b2.previousReportId, b1Id);

  const b2Id = String(b2._id);
  series.get(`p::${b1.seriesId}`).deletedReportIds.push(b2Id);
  const delHealedLeaf = await service.remove('p', b2Id, 1, user);
  assert.equal(delHealedLeaf.deleted, true);
  assert.equal(reports.has(b2Id), false);

  const c1 = await service.create('p', { type: 'PROJECT', title: 'Ambiguous Timeout Delete' }, user);
  const c1Id = String(c1._id);
  hooks.afterReportFindOneAndDeleteRemoved = async () => {
    throw new Error('MongoNetworkTimeoutError after server removed document');
  };

  await assert.rejects(
    () => service.remove('p', c1Id, 1, user),
    (e) => e.message.includes('MongoNetworkTimeoutError'),
  );
  hooks.afterReportFindOneAndDeleteRemoved = null;

  assert.equal(reports.has(c1Id), false);
  assert.deepEqual(series.get(`p::${c1.seriesId}`).deletedReportIds, [c1Id]);
  assert.deepEqual(series.get(`p::${c1.seriesId}`).pendingDeletes, []);
  await assert.rejects(
    () => service.createVersion('p', c1Id, {}, user),
    (e) => e.status === 404 || e.status === 409,
  );
});

test('complete MongoDB outage & service restart recovery for delete locks: never strips live locks before lease expiry, heals after lease expiry or startup migration', async () => {
  const hooks = {};
  let fakeNow = Date.parse('2026-11-29T06:00:00.000Z');
  const { reports, series, reportModel, seriesModel } = createStatefulModels(hooks);
  const repo = new ReportsRepository(reportModel, seriesModel, {
    lockLeaseMs: 10_000,
    now: () => fakeNow,
  });
  const access = {
    resolve: async () => ({
      mode: 'integrated',
      permissions: ['report.read.all', 'report.read.draft', 'report.create'],
    }),
    require: async () => ({
      mode: 'integrated',
      permissions: ['report.create', 'report.read.all', 'report.read.draft', 'report.delete'],
    }),
  };
  const source = {
    tasks: async () => [{ id: 't1', assigneeId: 'u', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }],
  };
  const service = new ReportsService(repo, access, source);

  const d1 = await service.create('p', { type: 'PROJECT', title: 'Outage Recovery Draft' }, user);
  const d1Id = String(d1._id);

  let mongoDown = false;
  hooks.beforeReportFindOneAndDelete = async () => {
    mongoDown = true;
    throw new Error('MongoServerSelectionError: connection refused');
  };
  hooks.onReportFindOne = async () => {
    if (mongoDown) {
      throw new Error('MongoServerSelectionError: still down during catch');
    }
  };

  await assert.rejects(
    () => service.remove('p', d1Id, 1, user),
    (e) => e.message.includes('MongoServerSelectionError'),
  );

  mongoDown = false;
  hooks.beforeReportFindOneAndDelete = null;
  hooks.onReportFindOne = null;
  fakeNow += 1_000;

  assert.equal(series.get(`p::${d1.seriesId}`).pendingDeletes.length, 1);

  await assert.rejects(
    () => service.createVersion('p', d1Id, {}, user),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () => service.remove('p', d1Id, 1, user),
    (e) => e.status === 409,
  );
  assert.equal(series.get(`p::${d1.seriesId}`).pendingDeletes.length, 1);

  fakeNow += 10_000;
  const delAfterLease = await service.remove('p', d1Id, 1, user);
  assert.equal(delAfterLease.deleted, true);
  assert.equal(reports.has(d1Id), false);
  assert.deepEqual(series.get(`p::${d1.seriesId}`).pendingDeletes, []);
  assert.deepEqual(series.get(`p::${d1.seriesId}`).deletedReportIds, [d1Id]);

  const rRoot = await service.create('p', { type: 'PROJECT', title: 'Restart Root' }, user);
  const rLeaf = await service.createVersion('p', String(rRoot._id), { expectedLatestVersion: 1 }, user);
  const rSurviving = await service.create('p', { type: 'PROJECT', title: 'Restart Surviving' }, user);

  series.get(`p::${rSurviving.seriesId}`).pendingDeletes.push({
    lockId: 'crash-lock-surviving',
    reportId: String(rSurviving._id),
    createdAt: new Date(fakeNow),
    expiresAt: new Date(fakeNow + 10_000),
  });

  reports.delete(String(rLeaf._id));
  series.get(`p::${rRoot.seriesId}`).pendingDeletes.push({
    lockId: 'crash-lock-deleted-leaf',
    reportId: String(rLeaf._id),
    createdAt: new Date(fakeNow),
    expiresAt: new Date(fakeNow + 10_000),
  });

  fakeNow += 1_000;
  const migrationOnBoot = new ReportsMigrationService(reportModel, seriesModel);
  await migrationOnBoot.migrateAndSyncIndexes();

  assert.deepEqual(series.get(`p::${rSurviving.seriesId}`).pendingDeletes, []);
  const delAfterBoot = await service.remove('p', String(rSurviving._id), 1, user);
  assert.equal(delAfterBoot.deleted, true);

  assert.deepEqual(series.get(`p::${rRoot.seriesId}`).pendingDeletes, []);
  assert.deepEqual(series.get(`p::${rRoot.seriesId}`).deletedReportIds, [String(rLeaf._id)]);
  assert.deepEqual(series.get(`p::${rRoot.seriesId}`).activeLinks, []);
  const delRootAfterLeafFinalized = await service.remove('p', String(rRoot._id), 1, user);
  assert.equal(delRootAfterLeafFinalized.deleted, true);
});

test('abandoned createVersion reservation recovery: mid-step create error, crash/restart, lease expiry, and multi-instance live lock safety', async () => {
  const hooks = {};
  let fakeNow = Date.parse('2026-11-29T07:00:00.000Z');
  const { reports, series, reportModel, seriesModel } = createStatefulModels(hooks);
  const repoPodA = new ReportsRepository(reportModel, seriesModel, {
    lockLeaseMs: 10_000,
    now: () => fakeNow,
  });
  const repoPodB = new ReportsRepository(reportModel, seriesModel, {
    lockLeaseMs: 10_000,
    now: () => fakeNow,
  });
  const access = {
    resolve: async () => ({
      mode: 'integrated',
      permissions: ['report.read.all', 'report.read.draft', 'report.create'],
    }),
    require: async () => ({
      mode: 'integrated',
      permissions: ['report.create', 'report.read.all', 'report.read.draft', 'report.delete'],
    }),
  };
  const source = {
    tasks: async () => [{ id: 't1', assigneeId: 'u', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }],
  };
  const serviceA = new ReportsService(repoPodA, access, source);
  const serviceB = new ReportsService(repoPodB, access, source);

  const p1 = await serviceA.create('p', { type: 'PROJECT', title: 'Reservation Error Parent' }, user);
  const p1Id = String(p1._id);

  let failCreateOnce = true;
  hooks.beforeReportCreate = async (input) => {
    if (failCreateOnce && input.previousReportId === p1Id) {
      failCreateOnce = false;
      throw new Error('Transient MongoDB insert failure during createVersion');
    }
  };

  await assert.rejects(
    () => serviceA.createVersion('p', p1Id, { expectedLatestVersion: 1 }, user),
    (e) => e.message.includes('Transient MongoDB insert failure'),
  );
  hooks.beforeReportCreate = null;

  assert.deepEqual(series.get(`p::${p1.seriesId}`).activeLinks, []);
  assert.equal(series.get(`p::${p1.seriesId}`).lastVersion, 2, 'Allocated v2 must not be reused');

  const v3 = await serviceA.createVersion('p', p1Id, { expectedLatestVersion: 2 }, user);
  assert.equal(v3.version, 3);
  await serviceA.remove('p', String(v3._id), 1, user);
  const delP1 = await serviceA.remove('p', p1Id, 1, user);
  assert.equal(delP1.deleted, true);

  const p2 = await serviceA.create('p', { type: 'PROJECT', title: 'Ambiguous Create Timeout Parent' }, user);
  const p2Id = String(p2._id);

  hooks.afterReportCreateInsert = async (doc) => {
    if (doc.previousReportId === p2Id) {
      throw new Error('MongoNetworkTimeoutError after child insert succeeded');
    }
  };

  await assert.rejects(
    () => serviceA.createVersion('p', p2Id, { expectedLatestVersion: 1 }, user),
    (e) => e.message.includes('MongoNetworkTimeoutError'),
  );
  hooks.afterReportCreateInsert = null;

  await assert.rejects(
    () => serviceA.remove('p', p2Id, 1, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );

  const p3 = await serviceA.create('p', { type: 'PROJECT', title: 'Crash Reservation Parent' }, user);
  const p3Id = String(p3._id);

  const alloc = await repoPodA.allocateNextVersionInSeries({
    projectId: 'p',
    seriesId: p3.seriesId,
    floorVersion: 1,
    parentReportId: p3Id,
    expectedLatestVersion: 1,
  });
  assert.equal(alloc.version, 2);
  assert.ok(alloc.reservationLinkId);

  fakeNow += 2_000;
  await assert.rejects(
    () => serviceB.remove('p', p3Id, 1, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );
  assert.equal(series.get(`p::${p3.seriesId}`).activeLinks.length, 1);

  fakeNow += 9_000;
  const delP3AfterExpiry = await serviceB.remove('p', p3Id, 1, user);
  assert.equal(delP3AfterExpiry.deleted, true);
  assert.equal(reports.has(p3Id), false);

  await assert.rejects(
    () =>
      repoPodA.create(
        {
          projectId: 'p',
          seriesId: p3.seriesId,
          version: alloc.version,
          previousReportId: p3Id,
          type: 'PROJECT',
          title: 'Zombie Child',
          createdBy: user.id,
          snapshot: p3.snapshot,
        },
        alloc.reservationLinkId,
      ),
    (e) => e.status === 409,
  );
  for (const doc of reports.values()) {
    assert.notEqual(doc.previousReportId, p3Id);
  }

  const pBeforeInsert = await serviceA.create('p', { type: 'PROJECT', title: 'Restart Before Insert' }, user);
  const pAfterInsert = await serviceA.create('p', { type: 'PROJECT', title: 'Restart After Insert' }, user);

  await repoPodA.allocateNextVersionInSeries({
    projectId: 'p',
    seriesId: pBeforeInsert.seriesId,
    floorVersion: 1,
    parentReportId: String(pBeforeInsert._id),
  });

  const allocAfter = await repoPodA.allocateNextVersionInSeries({
    projectId: 'p',
    seriesId: pAfterInsert.seriesId,
    floorVersion: 1,
    parentReportId: String(pAfterInsert._id),
  });
  const crashedChild = await reportModel.create({
    projectId: 'p',
    seriesId: pAfterInsert.seriesId,
    version: allocAfter.version,
    previousReportId: String(pAfterInsert._id),
    type: 'PROJECT',
    title: 'Persisted Before Crash',
    createdBy: user.id,
    snapshot: pAfterInsert.snapshot,
  });
  assert.equal(series.get(`p::${pAfterInsert.seriesId}`).activeLinks[0].childReportId, null);

  fakeNow += 1_000;
  const rebootMigration = new ReportsMigrationService(reportModel, seriesModel);
  await rebootMigration.migrateAndSyncIndexes();

  assert.deepEqual(series.get(`p::${pBeforeInsert.seriesId}`).activeLinks, []);
  const delBeforeInsert = await serviceB.remove('p', String(pBeforeInsert._id), 1, user);
  assert.equal(delBeforeInsert.deleted, true);

  assert.deepEqual(
    series.get(`p::${pAfterInsert.seriesId}`).activeLinks.map((l) => ({
      parentReportId: l.parentReportId,
      childReportId: l.childReportId,
    })),
    [
      {
        parentReportId: String(pAfterInsert._id),
        childReportId: String(crashedChild.toObject()._id),
      },
    ],
  );
  await assert.rejects(
    () => serviceB.remove('p', String(pAfterInsert._id), 1, user),
    (e) => e.status === 409 && e.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  );
});

test('recovery does not remove a reservation renewed after its snapshot was read', async () => {
  const now = Date.now();
  const renewedExpiry = new Date(now + 600000);
  const state = { activeLinks: [{ linkId: 'renewed', parentReportId: 'parent', childReportId: null, expiresAt: new Date(now - 1000) }], pendingDeletes: [], deletedReportIds: [] };
  const query = (value) => ({ select() { return this; }, sort() { return this; }, lean: async () => value });
  const series = {
    findOne: () => query(structuredClone(state)),
    updateOne: async (_filter, update) => {
      const remove = update.$pull?.activeLinks;
      if (remove) state.activeLinks = state.activeLinks.filter(link => !(link.linkId === remove.linkId && link.childReportId === remove.childReportId && (!('expiresAt' in remove) || Number(link.expiresAt) === Number(remove.expiresAt))));
    },
  };
  const reports = { find: () => ({ select() { return this; }, sort() { return this; }, lean: async () => { state.activeLinks[0].expiresAt = renewedExpiry; return []; } }) };
  await new ReportsRepository(reports, series).reconcileSeriesLocks('project', 'series');
  assert.equal(state.activeLinks.length, 1);
  assert.equal(state.activeLinks[0].expiresAt, renewedExpiry);
});

test('PROJECT and PERSONAL reports compute separated deep insights and export valid XLSX/CSV/PDF streams respecting permission redaction', async () => {
  const { reportModel, seriesModel } = createStatefulModels();
  const repo = new ReportsRepository(reportModel, seriesModel);
  const fullPerms = [
    'report.create',
    'report.read.all',
    'report.read.draft',
    'report.export',
  ];
  const publicReaderPerms = ['report.read.project', 'report.export'];
  const ownReaderPerms = ['report.read.own', 'report.export'];

  let currentPerms = fullPerms;
  const access = {
    resolve: async () => ({ mode: 'integrated', permissions: currentPerms }),
    require: async (_u, _p, perm) => {
      if (!currentPerms.includes(perm)) {
        const err = new Error(`Required permission: ${perm}`);
        err.status = 403;
        throw err;
      }
      return { mode: 'integrated', permissions: currentPerms };
    },
  };

  const dueSoonIso = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  const richTasks = [
    {
      id: 't-on-time',
      title: 'Thiết kế cơ sở dữ liệu',
      priority: 'HIGH',
      requirements: ['REQ-01: Chuẩn hóa chỉ mục'],
      note: 'Đã hoàn thành đúng tiến độ.',
      assigneeId: 'mem-1',
      status: 'DONE',
      createdAt: '2026-11-20T02:00:00Z',
      dueAt: '2026-11-25T10:00:00Z',
      approvedSubmission: {
        submittedAt: '2026-11-25T08:00:00Z',
        dueAt: '2026-11-25T10:00:00Z',
        approvedAt: '2026-11-25T12:00:00Z',
      },
    },
    {
      id: 't-late-30h',
      title: 'Viết API xuất báo cáo',
      priority: 'MEDIUM',
      requirements: ['REQ-02: Xuất XLSX/CSV/PDF nhị phân'],
      assigneeId: 'mem-2',
      status: 'DONE',
      createdAt: '2026-11-21T02:00:00Z',
      dueAt: '2026-11-25T10:00:00Z',
      approvedSubmission: {
        submittedAt: '2026-11-26T16:00:00Z',
        dueAt: '2026-11-25T10:00:00Z',
        approvedAt: '2026-11-26T18:00:00Z',
      },
    },
    {
      id: 't-review',
      title: 'Đồng bộ UI trang báo cáo',
      priority: 'LOW',
      assigneeId: 'mem-1',
      status: 'IN_REVIEW',
      createdAt: '2026-11-22T08:00:00Z',
      dueAt: '2026-11-25T10:00:00Z',
      currentSubmission: {
        submittedAt: '2026-11-25T09:00:00Z',
        dueAt: '2026-11-25T10:00:00Z',
      },
    },
    {
      id: 't-overdue',
      title: 'Khắc phục lỗi phục hồi khóa',
      priority: 'URGENT',
      requirements: ['REQ-A: Không gỡ khóa mù', 'REQ-B: Đối soát trạng thái thật'],
      note: 'Cần bổ sung minh chứng test lỗi giữa bước.',
      assigneeId: 'mem-2',
      status: 'IN_PROGRESS',
      createdAt: '2026-11-20T00:00:00Z',
      dueAt: '2020-01-01T00:00:00Z',
    },
    {
      id: 't-due-soon',
      title: 'Cập nhật tài liệu bàn giao',
      priority: 'HIGH',
      requirements: ['REQ-C: Ghi nhận vào HANDOFF-ANALYTICS.md'],
      note: 'Sắp đến hạn trong 24 giờ tới.',
      assigneeId: 'mem-2',
      status: 'TODO',
      createdAt: '2026-11-25T00:00:00Z',
      dueAt: dueSoonIso,
    },
  ];

  const service = new ReportsService(repo, access, { tasks: async () => richTasks });

  const proj = await service.create('p', { type: 'PROJECT', title: 'Báo cáo tổng thể đợt 1' }, user);
  assert.ok(proj.snapshot.projectInsights);
  assert.equal(proj.snapshot.personalInsights, undefined);
  assert.equal(proj.snapshot.projectInsights.summary.approvedOnTimeCount, 1);
  assert.equal(proj.snapshot.projectInsights.summary.approvedLateCount, 1);
  assert.equal(proj.snapshot.projectInsights.summary.onTimeRateAmongScored, 50);
  assert.equal(proj.snapshot.projectInsights.summary.awaitingReviewCount, 1);
  assert.equal(proj.snapshot.projectInsights.summary.overdueUnsubmittedCount, 1);
  assert.equal(proj.snapshot.projectInsights.summary.dueSoonCount, 1);
  assert.equal(proj.snapshot.projectInsights.summary.urgentActionCount, 2);
  assert.equal(proj.snapshot.projectInsights.urgentTasks.length, 2);
  assert.equal(proj.snapshot.projectInsights.urgentTasks[0].taskId, 't-overdue');
  assert.equal(proj.snapshot.projectInsights.urgentTasks[0].urgencyType, 'OVERDUE');
  assert.ok(proj.snapshot.projectInsights.urgentTasks[0].overdueDays > 0);
  assert.equal(proj.snapshot.projectInsights.urgentTasks[0].priority, 'URGENT');
  assert.equal(proj.snapshot.projectInsights.urgentTasks[0].assigneeId, 'mem-2');
  assert.deepEqual(proj.snapshot.projectInsights.urgentTasks[0].requirements, [
    'REQ-A: Không gỡ khóa mù',
    'REQ-B: Đối soát trạng thái thật',
  ]);
  assert.equal(
    proj.snapshot.projectInsights.urgentTasks[0].note,
    'Cần bổ sung minh chứng test lỗi giữa bước.',
  );
  assert.equal(proj.snapshot.projectInsights.urgentTasks[1].taskId, 't-due-soon');
  assert.equal(proj.snapshot.projectInsights.urgentTasks[1].urgencyType, 'DUE_SOON');
  assert.ok(proj.snapshot.projectInsights.urgentTasks[1].remainingHours > 0);
  assert.equal(proj.snapshot.projectInsights.memberBreakdown.length, 2);

  const pers = await service.create(
    'p',
    { type: 'PERSONAL', subjectUserId: 'mem-2', title: 'Đóng góp cá nhân mem-2' },
    user,
  );
  assert.ok(pers.snapshot.personalInsights);
  assert.equal(pers.snapshot.projectInsights, undefined);
  assert.equal(pers.snapshot.personalInsights.punctuality.late24To48hCount, 1);
  assert.equal(pers.snapshot.personalInsights.openTasksCount, 2);
  assert.equal(pers.snapshot.personalInsights.inProgressOnlyCount, 1);
  assert.equal(pers.snapshot.personalInsights.notStartedCount, 1);
  assert.equal(pers.snapshot.personalInsights.overdueUnsubmittedCount, 1);
  assert.equal(pers.snapshot.personalInsights.taskAssessments.length, 3);
  assert.equal(pers.snapshot.personalInsights.taskAssessments[0].taskScore, 8);
  assert.equal(pers.snapshot.personalInsights.taskAssessments[1].taskScore, null);
  assert.equal(pers.snapshot.personalInsights.taskAssessments[1].priority, 'URGENT');
  assert.deepEqual(pers.snapshot.personalInsights.taskAssessments[1].requirements, [
    'REQ-A: Không gỡ khóa mù',
    'REQ-B: Đối soát trạng thái thật',
  ]);
  assert.equal(
    pers.snapshot.personalInsights.taskAssessments[1].note,
    'Cần bổ sung minh chứng test lỗi giữa bước.',
  );

  const readStreamable = async (sf) => {
    const chunks = [];
    for await (const chunk of sf.getStream()) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  };

  const xlsxFull = await service.exportReport('p', String(proj._id), 'xlsx', user);
  const xlsxBuf = await readStreamable(xlsxFull);
  assert.equal(xlsxBuf.subarray(0, 4).toString('binary'), 'PK\x03\x04', 'XLSX must be a valid PKZIP archive');
  assert.ok(xlsxBuf.includes(Buffer.from('xl/worksheets/sheet1.xml')));
  assert.ok(xlsxBuf.includes(Buffer.from('xl/worksheets/sheet2.xml')), 'Authorized PROJECT XLSX includes urgent tasks sheet');
  assert.ok(xlsxBuf.includes(Buffer.from('xl/worksheets/sheet3.xml')), 'Authorized PROJECT XLSX includes member sheet');
  assert.ok(xlsxBuf.includes(Buffer.from('xl/worksheets/sheet4.xml')), 'Authorized PROJECT XLSX includes task trace sheet');

  const csvStr = xlsxText(xlsxBuf);
  assert.ok(csvStr.includes('Việc cần xử lý ngay'));
  assert.ok(csvStr.includes('Phân bổ thành viên'));
  assert.ok(csvStr.includes('REQ-A: Không gỡ khóa mù'));
  assert.ok(csvStr.includes('Cần bổ sung minh chứng test lỗi giữa bước.'));
  assert.ok(csvStr.includes('mem-1'));

  const csvPersStr = xlsxText(await readStreamable(await service.exportReport('p', String(pers._id), 'xlsx', user)));
  assert.ok(csvPersStr.includes('Tổng công việc còn mở (chưa Done)'));
  assert.ok(csvPersStr.includes('REQ-A: Không gỡ khóa mù'));

  const pdfFull = await service.exportReport('p', String(pers._id), 'pdf', user);
  const pdfStr = (await readStreamable(pdfFull)).toString('latin1');
  assert.match(pdfStr, /^%PDF-1\./);
  assert.ok(pdfStr.trimEnd().endsWith('%%EOF'));
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  async function pdfText(buffer) {
    const loading = getDocument({ data: new Uint8Array(buffer), useSystemFonts: false });
    const doc = await loading.promise;
    let result = '';
    for (let i = 1; i <= doc.numPages; i++) result += (await (await doc.getPage(i)).getTextContent()).items.map(x => x.str).join(' ') + ' ';
    await loading.destroy();
    return result;
  }
  assert.ok((await pdfText(Buffer.from(pdfStr, 'latin1'))).includes('BÁO CÁO ĐÓNG GÓP CÁ NHÂN'));
  const longComment = 'Nhận xét tiếng Việt: cần phân bổ công việc hợp lý. '.repeat(100) + 'KẾT THÚC NHẬN XÉT ĐẦY ĐỦ';
  await reportModel.findOneAndUpdate({ _id: String(pers._id) }, { $set: { ownerComment: longComment } }).lean();
  const longPdf = await readStreamable(await service.exportReport('p', String(pers._id), 'pdf', user));
  const extracted = (await pdfText(longPdf)).replace(/\s+/g, ' ');
  assert.ok(extracted.includes(longComment.replace(/\s+/g, ' ')), 'Entire long Unicode comment must survive PDF export');

  await reportModel.findOneAndUpdate({ _id: String(proj._id) }, { $set: { status: 'PUBLISHED' } }).lean();
  currentPerms = publicReaderPerms;

  const publicDetail = await service.detail('p', String(proj._id), user);
  assert.equal(publicDetail.snapshot, undefined);
  assert.ok(publicDetail.projectSummary);
  assert.equal(publicDetail.projectSummary.approvedOnTimeCount, 1);
  assert.equal(publicDetail.projectSummary.onTimeRateAmongScored, 50);

  const xlsxPublicBuf = await readStreamable(await service.exportReport('p', String(proj._id), 'xlsx', user));
  assert.ok(xlsxPublicBuf.includes(Buffer.from('xl/worksheets/sheet1.xml')));
  assert.equal(
    xlsxPublicBuf.includes(Buffer.from('xl/worksheets/sheet2.xml')),
    false,
    'Public PROJECT XLSX must NOT include urgent tasks or member breakdown sheets',
  );

  const csvPublicStr = xlsxText(xlsxPublicBuf);
  assert.equal(csvPublicStr.includes('mem-1'), false, 'Public PROJECT export must NOT leak member IDs');
  assert.equal(csvPublicStr.includes('REQ-A'), false, 'Public PROJECT export must NOT leak task requirements');

  const pdfPublicStr = (await readStreamable(await service.exportReport('p', String(proj._id), 'pdf', user))).toString('latin1');
  const publicText = await pdfText(Buffer.from(pdfPublicStr, 'latin1'));
  assert.equal(publicText.includes('mem-1'), false, 'Public PROJECT PDF must NOT leak member IDs');
  assert.equal(publicText.includes('REQ-A'), false);

  await reportModel.findOneAndUpdate({ _id: String(pers._id) }, { $set: { status: 'PUBLISHED' } }).lean();
  currentPerms = ownReaderPerms;
  await assert.rejects(
    () => service.exportReport('p', String(pers._id), 'xlsx', { id: 'other-user', accountRole: 'USER' }),
    (e) => e.status === 404,
  );
  const ownExport = await service.exportReport('p', String(pers._id), 'xlsx', { id: 'mem-2', accountRole: 'USER' });
  assert.equal((await readStreamable(ownExport)).subarray(0, 2).toString('ascii'), 'PK');

  currentPerms = ['report.read.all', 'report.read.draft'];
  await assert.rejects(
    () => service.exportReport('p', String(proj._id), 'pdf', user),
    (e) => e.status === 403,
  );
});
