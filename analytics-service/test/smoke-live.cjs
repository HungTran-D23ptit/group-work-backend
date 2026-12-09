const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');

const ANALYTICS_URL = (process.env.ANALYTICS_URL || 'http://localhost:3004').replace(/\/$/, '');
const AUTH_URL = (process.env.AUTH_URL || 'http://localhost:9101').replace(/\/$/, '');
const GATEWAY_URL = (process.env.GATEWAY_URL || 'http://localhost:3000').replace(/\/$/, '');
const MONGO_URI =
  process.env.MONGO_URI ||
  'mongodb://dev:dev@localhost:27017/groupwork_analytics?authSource=admin';
const EMAIL = process.env.SMOKE_EMAIL || 'member@ptit.edu.vn';
const PASSWORD = process.env.SMOKE_PASSWORD || 'Member123@';

async function requestJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}

async function verifyLiveMongoLegacyMigration() {
  const { ReportSchema } = require('../dist/modules/reports/schemas/report.schema');
  const { ReportSeriesSchema } = require('../dist/modules/reports/schemas/report-series.schema');
  const {
    ReportsMigrationService,
  } = require('../dist/modules/reports/services/reports-migration.service');

  const suffix = randomUUID().replace(/-/g, '').slice(0, 10);
  const tempReportsCol = `reports_smoke_mig_${suffix}`;
  const tempSeriesCol = `report_series_smoke_mig_${suffix}`;

  const conn = await mongoose.createConnection(MONGO_URI, {
    serverSelectionTimeoutMS: 5000,
  }).asPromise();

  try {
    const TempReportModel = conn.model(`SmokeReport_${suffix}`, ReportSchema, tempReportsCol);
    const TempSeriesModel = conn.model(
      `SmokeReportSeries_${suffix}`,
      ReportSeriesSchema,
      tempSeriesCol,
    );

    const rootId = new mongoose.Types.ObjectId();
    const childId = new mongoose.Types.ObjectId();
    const standaloneA = new mongoose.Types.ObjectId();
    const standaloneB = new mongoose.Types.ObjectId();
    const dupA = new mongoose.Types.ObjectId();
    const dupB = new mongoose.Types.ObjectId();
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
    const fixedUpdatedAt = new Date('2026-11-20T12:00:00.000Z');

    await conn.db.collection(tempReportsCol).insertMany([
      {
        _id: rootId,
        projectId: 'demo-analytics',
        type: 'PROJECT',
        title: 'Legacy Root',
        status: 'PUBLISHED',
        createdBy: 'u1',
        ownerComment: 'Keep root comment',
        revision: 2,
        snapshot: { dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-20T10:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
      {
        _id: childId,
        projectId: 'demo-analytics',
        previousReportId: rootId.toHexString(),
        type: 'PROJECT',
        title: 'Legacy Child',
        status: 'DRAFT',
        createdBy: 'u1',
        ownerComment: 'Keep child comment',
        revision: 1,
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-21T10:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
      {
        _id: standaloneA,
        projectId: 'demo-analytics',
        type: 'PERSONAL',
        subjectUserId: 'demo-member-1',
        title: 'Legacy Standalone A',
        status: 'DRAFT',
        createdBy: 'u1',
        ownerComment: '',
        revision: 1,
        snapshot: { dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'demo-member-1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-22T10:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
      {
        _id: standaloneB,
        projectId: 'demo-analytics',
        type: 'PERSONAL',
        subjectUserId: 'demo-member-2',
        title: 'Legacy Standalone B',
        status: 'DRAFT',
        createdBy: 'u1',
        ownerComment: '',
        revision: 1,
        snapshot: { dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't2', assigneeId: 'demo-member-2', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-23T10:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
      {
        _id: dupA,
        projectId: 'demo-analytics',
        seriesId: 'pre-index-dup',
        version: 1,
        previousReportId: null,
        type: 'PROJECT',
        title: 'Dup A',
        status: 'PUBLISHED',
        createdBy: 'u1',
        ownerComment: '',
        revision: 1,
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-24T10:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
      {
        _id: dupB,
        projectId: 'demo-analytics',
        seriesId: 'pre-index-dup',
        version: 1,
        previousReportId: dupA.toHexString(),
        type: 'PROJECT',
        title: 'Dup B',
        status: 'DRAFT',
        createdBy: 'u1',
        ownerComment: '',
        revision: 1,
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-24T11:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
    ]);

    const migrationService = new ReportsMigrationService(TempReportModel, TempSeriesModel);
    const run1 = await migrationService.migrateAndSyncIndexes();
    assert.equal(run1.scannedReportsCount, 6);
    assert.equal(run1.modifiedReportsCount, 5);

    const indexes = await conn.db.collection(tempReportsCol).indexes();
    const uniqueIdx = indexes.find((i) => i.name === 'projectId_1_seriesId_1_version_1');
    assert.ok(uniqueIdx && uniqueIdx.unique === true, 'Unique index must exist after migration');

    const rootAfter = await conn.db.collection(tempReportsCol).findOne({ _id: rootId });
    const childAfter = await conn.db.collection(tempReportsCol).findOne({ _id: childId });
    assert.equal(rootAfter.seriesId, rootId.toHexString());
    assert.equal(childAfter.seriesId, rootId.toHexString());
    assert.deepEqual([rootAfter.version, childAfter.version], [1, 2]);
    assert.equal(childAfter.previousReportId, rootId.toHexString());
    assert.equal(rootAfter.ownerComment, 'Keep root comment');
    assert.equal(rootAfter.updatedAt.toISOString(), fixedUpdatedAt.toISOString());

    const seriesDoc = await conn.db
      .collection(tempSeriesCol)
      .findOne({ projectId: 'demo-analytics', seriesId: rootId.toHexString() });
    assert.equal(seriesDoc.lastVersion, 2);

    const run2 = await migrationService.migrateAndSyncIndexes();
    assert.equal(run2.scannedReportsCount, 6);
    assert.equal(run2.modifiedReportsCount, 0);

    const liveParentId = new mongoose.Types.ObjectId();
    const liveChildId = new mongoose.Types.ObjectId();
    const swapParentId = new mongoose.Types.ObjectId();
    const swapChildId = new mongoose.Types.ObjectId();

    await conn.db.collection(tempReportsCol).insertMany([
      {
        _id: liveParentId,
        projectId: 'demo-analytics',
        seriesId: 'live-idx-partial',
        previousReportId: null,
        type: 'PROJECT',
        title: 'Unversioned Parent On Live Unique Index',
        status: 'PUBLISHED',
        createdBy: 'u1',
        ownerComment: '',
        revision: 1,
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-25T08:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
      {
        _id: liveChildId,
        projectId: 'demo-analytics',
        seriesId: 'live-idx-partial',
        version: 1,
        previousReportId: liveParentId.toHexString(),
        type: 'PROJECT',
        title: 'Version 1 Child On Live Unique Index',
        status: 'FINALIZED',
        createdBy: 'u1',
        ownerComment: '',
        revision: 1,
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-25T09:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
      {
        _id: swapParentId,
        projectId: 'demo-analytics',
        seriesId: 'live-idx-swap',
        version: 2,
        previousReportId: null,
        type: 'PROJECT',
        title: 'Swap Parent v2->v1',
        status: 'PUBLISHED',
        createdBy: 'u1',
        ownerComment: '',
        revision: 1,
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-26T08:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
      {
        _id: swapChildId,
        projectId: 'demo-analytics',
        seriesId: 'live-idx-swap',
        version: 1,
        previousReportId: swapParentId.toHexString(),
        type: 'PROJECT',
        title: 'Swap Child v1->v2',
        status: 'DRAFT',
        createdBy: 'u1',
        ownerComment: '',
        revision: 1,
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: new Date('2026-11-26T09:00:00.000Z'),
        updatedAt: fixedUpdatedAt,
      },
    ]);

    const liveIdxRun1 = await migrationService.migrateAndSyncIndexes();
    assert.equal(liveIdxRun1.modifiedReportsCount, 3);

    const liveParentAfter = await conn.db.collection(tempReportsCol).findOne({ _id: liveParentId });
    const liveChildAfter = await conn.db.collection(tempReportsCol).findOne({ _id: liveChildId });
    assert.deepEqual([liveParentAfter.version, liveChildAfter.version], [1, 2]);

    const swapParentAfter = await conn.db.collection(tempReportsCol).findOne({ _id: swapParentId });
    const swapChildAfter = await conn.db.collection(tempReportsCol).findOne({ _id: swapChildId });
    assert.deepEqual([swapParentAfter.version, swapChildAfter.version], [2, 3]);

    const liveIdxRun2 = await migrationService.migrateAndSyncIndexes();
    assert.equal(liveIdxRun2.modifiedReportsCount, 0);

    const { ReportsRepository } = require('../dist/modules/reports/repositories/reports.repository');
    const {
      REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
    } = require('../dist/modules/reports/schemas/report.schema');
    const tempRepo = new ReportsRepository(TempReportModel, TempSeriesModel);
    const ancDraftId = new mongoose.Types.ObjectId();
    const childRefId = new mongoose.Types.ObjectId();
    const frozenAncUpdatedAt = new Date('2026-11-26T14:00:00.000Z');
    const frozenChildUpdatedAt = new Date('2026-11-26T15:00:00.000Z');

    await conn.db.collection(tempReportsCol).insertMany([
      {
        _id: ancDraftId,
        projectId: 'demo-analytics',
        seriesId: 'imm-series',
        version: 1,
        previousReportId: null,
        type: 'PROJECT',
        title: 'Ancestor Draft v1',
        status: 'DRAFT',
        createdBy: 'u1',
        ownerComment: 'Source draft',
        revision: 1,
        aiStatus: 'PENDING',
        lastRefreshedAt: null,
        viewerGrants: [],
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: frozenAncUpdatedAt,
        updatedAt: frozenAncUpdatedAt,
      },
      {
        _id: childRefId,
        projectId: 'demo-analytics',
        seriesId: 'imm-series',
        version: 2,
        previousReportId: ancDraftId.toHexString(),
        type: 'PROJECT',
        title: 'Child v2',
        status: 'DRAFT',
        createdBy: 'u1',
        ownerComment: 'Immutable note',
        revision: 2,
        aiStatus: 'SUCCEEDED',
        lastRefreshedAt: null,
        viewerGrants: [],
        snapshot: { scope: 'ALL', dataSource: 'DEVELOPMENT_FIXTURE', tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }], overview: sampleOverview },
        createdAt: frozenChildUpdatedAt,
        updatedAt: frozenChildUpdatedAt,
      },
    ]);

    for (const childStatus of ['DRAFT', 'FINALIZED', 'PUBLISHED']) {
      await conn.db.collection(tempReportsCol).updateOne(
        { _id: childRefId },
        { $set: { status: childStatus } },
      );
      await assert.rejects(
        () =>
          tempRepo.deleteDraftByRevision({
            reportId: ancDraftId.toHexString(),
            projectId: 'demo-analytics',
            revision: 1,
          }),
        (err) => err.status === 409 && err.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
      );
    }

    const ancAfterBlocked = await conn.db.collection(tempReportsCol).findOne({ _id: ancDraftId });
    const childAfterBlocked = await conn.db.collection(tempReportsCol).findOne({ _id: childRefId });
    assert.ok(ancAfterBlocked);
    assert.equal(ancAfterBlocked.updatedAt.toISOString(), frozenAncUpdatedAt.toISOString());
    assert.equal(childAfterBlocked.previousReportId, ancDraftId.toHexString());
    assert.equal(childAfterBlocked.updatedAt.toISOString(), frozenChildUpdatedAt.toISOString());

    let liveFakeNow = Date.now();
    const timedTempRepo = new ReportsRepository(TempReportModel, TempSeriesModel, {
      lockLeaseMs: 10_000,
      now: () => liveFakeNow,
    });

    const recDraftId = new mongoose.Types.ObjectId();
    const recSeriesId = 'live-lock-recovery-series';
    await conn.db.collection(tempReportsCol).insertOne({
      _id: recDraftId,
      projectId: 'demo-analytics',
      seriesId: recSeriesId,
      version: 1,
      previousReportId: null,
      type: 'PROJECT',
      title: 'Live Lock Recovery Draft',
      status: 'DRAFT',
      createdBy: 'u1',
      ownerComment: '',
      revision: 1,
      aiStatus: 'PENDING',
      lastRefreshedAt: null,
      viewerGrants: [],
      snapshot: {
        scope: 'ALL',
        dataSource: 'DEVELOPMENT_FIXTURE',
        tasks: [{ id: 't1', assigneeId: 'u1', status: 'DONE', dueAt: '2026-11-25T10:00:00Z' }],
        overview: sampleOverview,
      },
      createdAt: frozenAncUpdatedAt,
      updatedAt: frozenAncUpdatedAt,
    });

    const liveAlloc = await timedTempRepo.allocateNextVersionInSeries({
      projectId: 'demo-analytics',
      seriesId: recSeriesId,
      floorVersion: 1,
      parentReportId: recDraftId.toHexString(),
      expectedLatestVersion: 1,
    });
    assert.equal(liveAlloc.version, 2);

    await assert.rejects(
      () =>
        timedTempRepo.deleteDraftByRevision({
          reportId: recDraftId.toHexString(),
          projectId: 'demo-analytics',
          revision: 1,
        }),
      (err) => err.status === 409 && err.message === REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
    );

    await migrationService.migrateAndSyncIndexes();
    const recSeriesAfterBoot = await conn.db
      .collection(tempSeriesCol)
      .findOne({ projectId: 'demo-analytics', seriesId: recSeriesId });
    assert.equal(recSeriesAfterBoot.lastVersion, 2);
    assert.equal(recSeriesAfterBoot.activeLinks.length, 0);

    await conn.db.collection(tempSeriesCol).updateOne(
      { projectId: 'demo-analytics', seriesId: recSeriesId },
      {
        $set: {
          deletedReportIds: [recDraftId.toHexString()],
          pendingDeletes: [
            {
              lockId: 'live-unexpired-lock',
              reportId: recDraftId.toHexString(),
              createdAt: new Date(liveFakeNow),
              expiresAt: new Date(liveFakeNow + 10_000),
            },
          ],
        },
      },
    );

    const blockedWhileUnexpired = await timedTempRepo.deleteDraftByRevision({
      reportId: recDraftId.toHexString(),
      projectId: 'demo-analytics',
      revision: 1,
    });
    assert.equal(blockedWhileUnexpired, false);

    liveFakeNow += 11_000;
    const deletedAfterRecovery = await timedTempRepo.deleteDraftByRevision({
      reportId: recDraftId.toHexString(),
      projectId: 'demo-analytics',
      revision: 1,
    });
    assert.equal(deletedAfterRecovery, true);
    assert.equal(
      await conn.db.collection(tempReportsCol).countDocuments({ _id: recDraftId }),
      0,
    );
  } finally {
    await conn.db.dropCollection(tempReportsCol).catch(() => {});
    await conn.db.dropCollection(tempSeriesCol).catch(() => {});
    await conn.close();
  }
}

async function run() {
  const createdDrafts = new Map();
  const createdSeriesIds = new Set();
  let token = '';

  const health = await requestJson(`${ANALYTICS_URL}/health`);
  assert.equal(health.status, 200, `Analytics /health failed: ${JSON.stringify(health)}`);
  assert.equal(health.body?.data?.database?.status, 'connected');

  const authHealth = await requestJson(`${AUTH_URL}/health`);
  assert.equal(authHealth.status, 200, `Auth /health failed: ${JSON.stringify(authHealth)}`);

  const gatewayHealth = await requestJson(`${GATEWAY_URL}/health`);
  assert.equal(gatewayHealth.status, 200, `Gateway /health failed: ${JSON.stringify(gatewayHealth)}`);

  const corsPreflight = await fetch(`${ANALYTICS_URL}/analytics/projects/demo-analytics/reports`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://127.0.0.1:5173',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  assert.ok(
    corsPreflight.status === 200 || corsPreflight.status === 204,
    `CORS preflight failed with ${corsPreflight.status}`,
  );
  assert.ok(corsPreflight.headers.get('access-control-allow-origin'));

  const swagger = await requestJson(`${ANALYTICS_URL}/docs-json`);
  assert.equal(swagger.status, 200, 'Swagger /docs-json unavailable');
  assert.ok(swagger.body?.paths?.['/analytics/projects/{projectId}/reports']);
  assert.ok(swagger.body?.paths?.['/analytics/projects/{projectId}/reports/{reportId}/refresh']);
  assert.ok(swagger.body?.paths?.['/analytics/projects/{projectId}/reports/{reportId}/versions']);

  const unauthSession = await requestJson(`${ANALYTICS_URL}/analytics/session`);
  assert.equal(unauthSession.status, 401, 'Missing token must return 401');

  const login = await requestJson(`${AUTH_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  assert.equal(login.status, 201, `Auth login failed: ${JSON.stringify(login.body)}`);
  token = login.body?.data?.accessToken;
  assert.ok(token, 'Missing accessToken from Auth login');

  const authHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  try {
    const session = await requestJson(`${ANALYTICS_URL}/analytics/session`, { headers: authHeaders });
    assert.equal(session.status, 200);
    assert.ok(session.body?.data?.id);

    const gatewayCaps = await requestJson(
      `${GATEWAY_URL}/api/analytics/projects/demo-analytics/analysis/capabilities`,
      { headers: authHeaders },
    );
    assert.equal(
      gatewayCaps.status,
      200,
      `Gateway proxy to Analytics failed: ${JSON.stringify(gatewayCaps.body)}`,
    );
    assert.ok(gatewayCaps.body?.data?.permissions?.includes('report.create'));

    const otherCaps = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/real-project-forbidden/analysis/capabilities`,
      { headers: authHeaders },
    );
    assert.equal(otherCaps.status, 403);

    const caps = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/analysis/capabilities`,
      { headers: authHeaders },
    );
    assert.equal(caps.status, 200);
    assert.ok(caps.body?.data?.permissions?.includes('report.create'));

    const overview = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/analysis/overview`,
      { headers: authHeaders },
    );
    assert.equal(overview.status, 200);
    assert.equal(overview.body?.data?.dataSource, 'DEVELOPMENT_FIXTURE');

    const workload = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/analysis/workload`,
      { headers: authHeaders },
    );
    assert.equal(workload.status, 200);
    assert.equal(workload.body?.data?.length, 2);

    const createProject = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ type: 'PROJECT', title: '[SMOKE] Project Snapshot v1' }),
      },
    );
    assert.equal(createProject.status, 201, `Create PROJECT failed: ${JSON.stringify(createProject.body)}`);
    const projectV1 = createProject.body.data;
    createdDrafts.set(projectV1._id, projectV1.revision);
    createdSeriesIds.add(projectV1.seriesId);
    assert.equal(projectV1.version, 1);
    assert.equal(projectV1.previousReportId, null);
    assert.ok(projectV1.seriesId);
    assert.equal(projectV1.snapshot.scope, 'ALL');
    assert.equal(projectV1.snapshot.dataSource, 'DEVELOPMENT_FIXTURE');

    const createPersonalScoped = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          type: 'PERSONAL',
          title: '[SMOKE] Personal Scoped Snapshot',
          subjectUserId: 'demo-member-2',
          scope: {
            mode: 'DATE_RANGE',
            fromDate: '2026-11-25',
            toDate: '2026-11-25',
            dateBasis: 'CREATED_AT',
            periodLabel: 'Smoke Ngày 25/11 VN',
          },
        }),
      },
    );
    assert.equal(
      createPersonalScoped.status,
      201,
      `Create scoped PERSONAL failed: ${JSON.stringify(createPersonalScoped.body)}`,
    );
    const personalScoped = createPersonalScoped.body.data;
    createdDrafts.set(personalScoped._id, personalScoped.revision);
    createdSeriesIds.add(personalScoped.seriesId);
    assert.equal(personalScoped.snapshot.scope, 'DATE_RANGE');
    assert.equal(personalScoped.snapshot.dateRange.timezone, 'Asia/Ho_Chi_Minh');
    assert.deepEqual(
      personalScoped.snapshot.tasks.map((t) => t.id),
      ['demo-task-4'],
    );
    assert.ok(projectV1.snapshot.projectInsights, 'PROJECT report must include projectInsights');
    assert.ok(personalScoped.snapshot.personalInsights, 'PERSONAL report must include personalInsights');

    const liveXlsxRes = await fetch(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}/export?format=xlsx`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    assert.equal(liveXlsxRes.status, 200);
    assert.equal(
      Buffer.from(await liveXlsxRes.arrayBuffer()).subarray(0, 4).toString('binary'),
      'PK\x03\x04',
    );

    const livePdfRes = await fetch(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${personalScoped._id}/export?format=pdf`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    assert.equal(livePdfRes.status, 200);
    assert.equal(
      Buffer.from(await livePdfRes.arrayBuffer()).subarray(0, 8).toString('ascii'),
      '%PDF-1.3',
    );

    const invalidDateRes = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          type: 'PROJECT',
          title: '[SMOKE] Invalid Calendar Date',
          scope: {
            mode: 'DATE_RANGE',
            fromDate: '2026-02-29',
            toDate: '2026-03-01',
            dateBasis: 'CREATED_AT',
          },
        }),
      },
    );
    assert.equal(invalidDateRes.status, 400);

    const emptyRangeRes = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          type: 'PERSONAL',
          subjectUserId: 'demo-member-1',
          title: '[SMOKE] Empty Range',
          scope: {
            mode: 'DATE_RANGE',
            fromDate: '2026-11-27',
            toDate: '2026-11-27',
            dateBasis: 'APPROVED_AT',
          },
        }),
      },
    );
    assert.equal(emptyRangeRes.status, 422);

    const patchOk = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ revision: 1, ownerComment: 'Smoke comment v1' }),
      },
    );
    assert.equal(patchOk.status, 200);
    assert.equal(patchOk.body.data.revision, 2);
    createdDrafts.set(projectV1._id, 2);

    const patchStale = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ revision: 1, ownerComment: 'Stale write' }),
      },
    );
    assert.equal(patchStale.status, 409);

    const refreshStale = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}/refresh`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ revision: 1 }),
      },
    );
    assert.equal(refreshStale.status, 409);

    const refreshOk = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}/refresh`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ revision: 2 }),
      },
    );
    assert.equal(refreshOk.status, 200);
    assert.equal(refreshOk.body.data.version, 1);
    assert.equal(refreshOk.body.data.revision, 3);
    assert.equal(refreshOk.body.data.aiStatus, 'PENDING');
    assert.ok(refreshOk.body.data.lastRefreshedAt);
    createdDrafts.set(projectV1._id, 3);

    const v1BeforeCreateV2 = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}`,
      { headers: authHeaders },
    );
    assert.equal(v1BeforeCreateV2.status, 200);

    const createV2 = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}/versions`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ expectedLatestVersion: 1 }),
      },
    );
    assert.equal(createV2.status, 201, `Create v2 failed: ${JSON.stringify(createV2.body)}`);
    const projectV2 = createV2.body.data;
    createdDrafts.set(projectV2._id, projectV2.revision);
    assert.equal(projectV2.seriesId, projectV1.seriesId);
    assert.equal(projectV2.version, 2);
    assert.equal(projectV2.previousReportId, projectV1._id);

    const v1AfterCreateV2 = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}`,
      { headers: authHeaders },
    );
    assert.equal(v1AfterCreateV2.body.data.revision, v1BeforeCreateV2.body.data.revision);
    assert.equal(v1AfterCreateV2.body.data.updatedAt, v1BeforeCreateV2.body.data.updatedAt);
    assert.equal(v1AfterCreateV2.body.data.ownerComment, 'Smoke comment v1');

    const createVersionConflict = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}/versions`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ expectedLatestVersion: 1 }),
      },
    );
    assert.equal(createVersionConflict.status, 409);

    const createV3 = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV2._id}/versions`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ expectedLatestVersion: 2 }),
      },
    );
    assert.equal(createV3.status, 201, `Create v3 failed: ${JSON.stringify(createV3.body)}`);
    const projectV3 = createV3.body.data;
    createdDrafts.set(projectV3._id, projectV3.revision);
    assert.equal(projectV3.version, 3);
    assert.equal(projectV3.previousReportId, projectV2._id);

    const delSourceV1Blocked = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}?revision=${createdDrafts.get(projectV1._id)}`,
      { method: 'DELETE', headers: authHeaders },
    );
    assert.equal(delSourceV1Blocked.status, 409);
    assert.equal(
      delSourceV1Blocked.body.message,
      'Bản này là nguồn của phiên bản khác nên không thể xóa.',
    );

    const delSourceV2Blocked = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV2._id}?revision=${projectV2.revision}`,
      { method: 'DELETE', headers: authHeaders },
    );
    assert.equal(delSourceV2Blocked.status, 409);
    assert.equal(
      delSourceV2Blocked.body.message,
      'Bản này là nguồn của phiên bản khác nên không thể xóa.',
    );

    const delLeafStale = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV3._id}?revision=99`,
      { method: 'DELETE', headers: authHeaders },
    );
    assert.equal(delLeafStale.status, 409);

    const delLatestV3 = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV3._id}?revision=${projectV3.revision}`,
      { method: 'DELETE', headers: authHeaders },
    );
    assert.equal(delLatestV3.status, 200);
    createdDrafts.delete(projectV3._id);

    const versionsAfterDel = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV1._id}/versions`,
      { headers: authHeaders },
    );
    assert.equal(versionsAfterDel.status, 200);
    assert.equal(versionsAfterDel.body.data.latestVersion, 3);
    assert.deepEqual(
      versionsAfterDel.body.data.items.map((item) => item.version),
      [2, 1],
    );

    const createV4 = await requestJson(
      `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV2._id}/versions`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ expectedLatestVersion: 3 }),
      },
    );
    assert.equal(createV4.status, 201);
    const projectV4 = createV4.body.data;
    createdDrafts.set(projectV4._id, projectV4.revision);
    assert.equal(projectV4.version, 4);
    assert.equal(projectV4.previousReportId, projectV2._id);

    const [concCreateFromV4, concDelSameV4] = await Promise.all([
      requestJson(
        `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV4._id}/versions`,
        { method: 'POST', headers: authHeaders, body: JSON.stringify({}) },
      ),
      requestJson(
        `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV4._id}?revision=1`,
        { method: 'DELETE', headers: authHeaders },
      ),
    ]);

    if (concCreateFromV4.status === 201) {
      assert.equal(concDelSameV4.status, 409);
      assert.equal(
        concDelSameV4.body.message,
        'Bản này là nguồn của phiên bản khác nên không thể xóa.',
      );
      const v5Child = concCreateFromV4.body.data;
      createdDrafts.set(v5Child._id, v5Child.revision);
      const checkV4Alive = await requestJson(
        `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV4._id}`,
        { headers: authHeaders },
      );
      assert.equal(checkV4Alive.status, 200);
    } else {
      assert.equal(concCreateFromV4.status, 409);
      assert.equal(concDelSameV4.status, 200);
      createdDrafts.delete(projectV4._id);
    }

    const [concCreateA, concCreateB] = await Promise.all([
      requestJson(
        `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV2._id}/versions`,
        { method: 'POST', headers: authHeaders, body: JSON.stringify({}) },
      ),
      requestJson(
        `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${projectV2._id}/versions`,
        { method: 'POST', headers: authHeaders, body: JSON.stringify({}) },
      ),
    ]);
    assert.equal(concCreateA.status, 201);
    assert.equal(concCreateB.status, 201);
    createdDrafts.set(concCreateA.body.data._id, concCreateA.body.data.revision);
    createdDrafts.set(concCreateB.body.data._id, concCreateB.body.data.revision);
    assert.notEqual(concCreateA.body.data.version, concCreateB.body.data.version);

    await verifyLiveMongoLegacyMigration();
  } finally {
    for (const [id, revision] of [...createdDrafts.entries()].reverse()) {
      const del = await requestJson(
        `${ANALYTICS_URL}/analytics/projects/demo-analytics/reports/${id}?revision=${revision}`,
        { method: 'DELETE', headers: authHeaders },
      );
      assert.equal(del.status, 200, `Cleanup failed for ${id}: ${JSON.stringify(del.body)}`);
    }

    if (createdSeriesIds.size > 0) {
      const cleanConn = await mongoose.createConnection(MONGO_URI, {
        serverSelectionTimeoutMS: 5000,
      }).asPromise();
      try {
        for (const sId of createdSeriesIds) {
          const remaining = await cleanConn.db
            .collection('reports')
            .countDocuments({ projectId: 'demo-analytics', seriesId: sId });
          if (remaining === 0) {
            await cleanConn.db
              .collection('report_series')
              .deleteOne({ projectId: 'demo-analytics', seriesId: sId });
          }
        }
      } finally {
        await cleanConn.close();
      }
    }
  }

  console.log(
    'LIVE_SMOKE_PASS: Auth(9101) + Gateway(3000) + Analytics(3004) + MongoDB(27017) verified (VN DATE_RANGE, refresh, source-delete 409 lock, leaf delete without version reuse, concurrent create+delete serialization, idempotent legacy migration, and scoped cleanup).',
  );
}

run().catch((err) => {
  console.error('LIVE_SMOKE_FAIL:', err);
  process.exit(1);
});
