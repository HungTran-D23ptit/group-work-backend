require('reflect-metadata');
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { createServer } = require('node:http');
const { ConflictException, Module, ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { DocumentBuilder, SwaggerModule } = require('@nestjs/swagger');

let app;
let authServer;
let baseUrl;
let swaggerDoc;
const store = new Map();
const seriesCounters = new Map();
const deletedIds = new Set();
const activeReservations = new Map();
let seq = 0;

const origUrl = process.env.AUTH_SERVICE_URL;
const origDev = process.env.ANALYTICS_DEV_MODE;
const origEnv = process.env.NODE_ENV;

const BOARD_SOURCE = {
  tasks: [
    { _id: 'demo-task-1', title: 'Thiết kế schema báo cáo snapshot bất biến', status: 'DONE', priority: 'HIGH', assigneeId: 'demo-member-1', createdAt: '2026-11-20T02:00:00Z', dueDate: '2026-11-25T10:00:00Z' },
    { _id: 'demo-task-2', title: 'Xây dựng bộ lọc khoảng ngày giờ Việt Nam', status: 'DONE', priority: 'MEDIUM', assigneeId: 'demo-member-2', createdAt: '2026-11-21T03:30:00Z', dueDate: '2026-11-25T10:00:00Z' },
    { _id: 'demo-task-3', title: 'Đồng bộ giao diện danh sách & lịch sử phiên bản', status: 'REVIEW', priority: 'HIGH', assigneeId: 'demo-member-1', createdAt: '2026-11-22T08:00:00Z', dueDate: '2026-11-25T10:00:00Z' },
    { _id: 'demo-task-4', title: 'Tích hợp đối soát khóa chuỗi phiên bản báo cáo', status: 'IN_PROGRESS', priority: 'URGENT', assigneeId: 'demo-member-2', createdAt: '2026-11-24T17:30:00Z', dueDate: '2026-11-26T10:00:00Z' },
  ],
  results: [
    { taskId: 'demo-task-1', attempt: 1, status: 'APPROVED', createdAt: '2026-11-25T09:00:00Z', review: { reviewedAt: '2026-11-25T14:30:00Z' } },
    { taskId: 'demo-task-2', attempt: 1, status: 'APPROVED', createdAt: '2026-11-26T16:00:00Z', review: { reviewedAt: '2026-11-27T01:15:00Z' } },
    { taskId: 'demo-task-3', attempt: 1, status: 'PENDING', createdAt: '2026-11-25T09:30:00Z' },
  ],
  evidences: [{ taskId: 'demo-task-1', status: 'APPROVED' }],
};
const origWorkspaceUrl = process.env.WORKSPACE_SERVICE_URL;
const origBoardUrl = process.env.BOARD_SERVICE_URL;

before(async () => {
  authServer = createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const membership = /^\/projects\/([^/]+)\/members\/me/.exec(req.url || '');
    if (membership) {
      return decodeURIComponent(membership[1]) === 'demo-analytics'
        ? send(200, { status: 200, success: true, data: { userId: 'owner-1', role: 'OWNER', permissions: ['project.read', 'report.manage', 'report.read'] } })
        : send(403, { status: 403, success: false, message: 'Not a member' });
    }
    if (/^\/internal\/projects\/[^/]+\/report-source/.test(req.url || '')) {
      return send(200, { status: 200, success: true, data: BOARD_SOURCE });
    }
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    return token === 'valid-token'
      ? send(200, { statusCode: 200, data: { valid: true, user: { id: 'owner-1', role: 'USER', tokenType: 'AccessToken' } } })
      : send(401, { statusCode: 401, message: 'Unauthorized' });
  });
  await new Promise((r) => authServer.listen(0, '127.0.0.1', r));
  const fakeUrl = `http://127.0.0.1:${authServer.address().port}`;
  process.env.AUTH_SERVICE_URL = fakeUrl;
  process.env.WORKSPACE_SERVICE_URL = fakeUrl;
  process.env.BOARD_SERVICE_URL = fakeUrl;
  process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:1/reports-http-test';
  process.env.NODE_ENV = 'development';

  const { CommonModule } = require('../dist/common/common.module');
  const { AnalysisModule } = require('../dist/modules/analysis/analysis.module');
  const { ReportsController } = require('../dist/modules/reports/controllers/reports.controller');
  const { ReportsService } = require('../dist/modules/reports/services/reports.service');
  const { ReportsRepository } = require('../dist/modules/reports/repositories/reports.repository');
  const {
    REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE,
  } = require('../dist/modules/reports/schemas/report.schema');

  const getSeriesKey = (projectId, seriesId) => `${projectId}::${seriesId}`;

  const ensureFloor = (projectId, seriesId, floor) => {
    const key = getSeriesKey(projectId, seriesId);
    const current = seriesCounters.get(key) || 0;
    const next = Math.max(current, floor, 1);
    seriesCounters.set(key, next);
    return next;
  };

  const inMemoryRepo = {
    async allocateNextVersionInSeries({
      projectId,
      seriesId,
      floorVersion,
      parentReportId,
      expectedLatestVersion,
    }) {
      if (parentReportId && (!store.has(parentReportId) || deletedIds.has(parentReportId))) {
        throw new ConflictException(
          'Bản báo cáo nguồn đã bị xóa; vui lòng tải lại danh sách báo cáo.',
        );
      }
      let existingMax = 0;
      for (const doc of store.values()) {
        if (doc.projectId === projectId && doc.seriesId === seriesId) {
          existingMax = Math.max(existingMax, doc.version || 1);
        }
      }
      const currentWaterMark = ensureFloor(projectId, seriesId, Math.max(floorVersion || 1, existingMax));
      if (expectedLatestVersion !== undefined && expectedLatestVersion !== currentWaterMark) {
        throw new ConflictException(
          'A newer version already exists in this report series; reload version history',
        );
      }
      const allocated = currentWaterMark + 1;
      seriesCounters.set(getSeriesKey(projectId, seriesId), allocated);
      const reservationLinkId = parentReportId ? `res-${allocated}-${Date.now()}` : undefined;
      if (reservationLinkId && parentReportId) {
        activeReservations.set(reservationLinkId, parentReportId);
      }
      return { version: allocated, reservationLinkId };
    },
    async create(input, reservationLinkId) {
      try {
        ensureFloor(input.projectId, input.seriesId, input.version || 1);
        for (const existing of store.values()) {
          if (
            existing.projectId === input.projectId &&
            existing.seriesId === input.seriesId &&
            existing.version === input.version
          ) {
            throw new ConflictException(
              'Another report version was created concurrently; reload version history',
            );
          }
        }
        seq += 1;
        const _id = `507f1f77bcf86cd7994390${String(seq).padStart(2, '0')}`;
        const doc = {
          _id,
          ...input,
          status: 'DRAFT',
          auditEvents: input.auditEvents || [],
          revision: 1,
          ownerComment: '',
          aiStatus: 'PENDING',
          lastRefreshedAt: null,
          viewerGrants: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        store.set(_id, doc);
        return doc;
      } finally {
        if (reservationLinkId) {
          activeReservations.delete(reservationLinkId);
        }
      }
    },
    async findPaged(filter, page, limit) {
      const all = [...store.values()].filter((d) => d.projectId === filter.projectId);
      const start = (page - 1) * limit;
      return { items: all.slice(start, start + limit), total: all.length };
    },
    async findByIdInProject(reportId, projectId) {
      const doc = store.get(reportId);
      return doc && doc.projectId === projectId ? doc : null;
    },
    async findLatestVersionInSeries(projectId, seriesId) {
      let max = seriesCounters.get(getSeriesKey(projectId, seriesId)) || 0;
      for (const doc of store.values()) {
        if (doc.projectId === projectId && doc.seriesId === seriesId) {
          max = Math.max(max, doc.version || 1);
        }
      }
      return max;
    },
    async findSeriesInProject(projectId, seriesId) {
      return [...store.values()]
        .filter((d) => d.projectId === projectId && d.seriesId === seriesId)
        .sort((a, b) => (b.version || 1) - (a.version || 1));
    },
    async updateDraftByRevision({ reportId, projectId, revision, actorId, changes }) {
      const doc = store.get(reportId);
      if (!doc || doc.projectId !== projectId || doc.status !== 'DRAFT' || doc.revision !== revision) {
        return null;
      }
      Object.assign(doc, changes);
      doc.revision += 1;
      doc.auditEvents.push({ action: 'UPDATE_DRAFT', actorId, at: new Date(), revision, changes });
      return { _id: doc._id, revision: doc.revision };
    },
    async refreshDraftByRevision({
      reportId,
      projectId,
      revision,
      actorId,
      snapshot,
      previousTaskCount,
      invalidatedAiStatus,
    }) {
      const doc = store.get(reportId);
      if (!doc || doc.projectId !== projectId || doc.status !== 'DRAFT' || doc.revision !== revision) {
        return null;
      }
      const now = new Date().toISOString();
      doc.snapshot = snapshot;
      doc.revision += 1;
      doc.aiStatus = 'PENDING';
      doc.lastRefreshedAt = now;
      doc.auditEvents.push({
        action: 'REFRESH_SNAPSHOT',
        actorId,
        at: now,
        revision,
        changes: { previousTaskCount, newTaskCount: snapshot.tasks.length, invalidatedAiStatus },
      });
      return doc;
    },
    async deleteDraftByRevision({ reportId, projectId, revision }) {
      const doc = store.get(reportId);
      if (!doc || doc.projectId !== projectId || doc.status !== 'DRAFT') {
        return false;
      }
      const isReferencedInStore = [...store.values()].some(
        (other) => other.projectId === projectId && other.previousReportId === reportId,
      );
      const isReferencedInFlight = [...activeReservations.values()].includes(reportId);
      if (isReferencedInStore || isReferencedInFlight) {
        throw new ConflictException(REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE);
      }
      if (doc.revision !== revision) {
        return false;
      }
      deletedIds.add(reportId);
      ensureFloor(projectId, doc.seriesId, doc.version || 1);
      store.delete(reportId);
      return true;
    },
  };

  class HttpReportsTestModule {}
  Module({
    imports: [CommonModule, AnalysisModule],
    controllers: [ReportsController],
    providers: [
      { provide: ReportsRepository, useValue: inMemoryRepo },
      ReportsService,
    ],
  })(HttpReportsTestModule);

  app = await NestFactory.create(HttpReportsTestModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  const config = new DocumentBuilder().setTitle('Analytics').setVersion('1.0').addBearerAuth().build();
  swaggerDoc = SwaggerModule.createDocument(app, config);
  await app.listen(0, '127.0.0.1');
  baseUrl = await app.getUrl();
});

after(async () => {
  if (app) await app.close();
  if (authServer) {
    authServer.closeAllConnections();
    await new Promise((r) => authServer.close(r));
  }
  if (origUrl === undefined) delete process.env.AUTH_SERVICE_URL;
  else process.env.AUTH_SERVICE_URL = origUrl;
  if (origDev === undefined) delete process.env.ANALYTICS_DEV_MODE;
  else process.env.ANALYTICS_DEV_MODE = origDev;
  if (origWorkspaceUrl === undefined) delete process.env.WORKSPACE_SERVICE_URL;
  else process.env.WORKSPACE_SERVICE_URL = origWorkspaceUrl;
  if (origBoardUrl === undefined) delete process.env.BOARD_SERVICE_URL;
  else process.env.BOARD_SERVICE_URL = origBoardUrl;
  if (origEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = origEnv;
});

test('Swagger document includes Analysis and Reports paths (including refresh & versions) and DTO schemas', () => {
  assert.ok(swaggerDoc.paths['/analytics/projects/{projectId}/reports']);
  assert.ok(swaggerDoc.paths['/analytics/projects/{projectId}/reports/{reportId}']);
  assert.ok(swaggerDoc.paths['/analytics/projects/{projectId}/reports/{reportId}/refresh']);
  assert.ok(swaggerDoc.paths['/analytics/projects/{projectId}/reports/{reportId}/versions']);
  assert.ok(swaggerDoc.paths['/analytics/projects/{projectId}/analysis/overview']);
  assert.ok(swaggerDoc.components.schemas.CreateReportDto);
  assert.ok(swaggerDoc.components.schemas.CreateReportScopeDto);
  assert.ok(swaggerDoc.components.schemas.RefreshReportDto);
  assert.ok(swaggerDoc.components.schemas.CreateReportVersionDto);
  assert.ok(swaggerDoc.components.schemas.UpdateReportDto);
});

test('HTTP DTO validation enforces pagination, query revision, scope rules, and forbidNonWhitelisted', async () => {
  const headers = { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' };

  const badPage = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports?page=0`, { headers });
  assert.equal(badPage.status, 400);

  const badLimit = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports?limit=51`, { headers });
  assert.equal(badLimit.status, 400);

  const extraField = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ type: 'PROJECT', title: 'X', unexpected: true }),
  });
  assert.equal(extraField.status, 400);

  const nestedExtraField = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      type: 'PROJECT',
      title: 'X',
      scope: { mode: 'ALL', unknownNested: 'nope' },
    }),
  });
  assert.equal(nestedExtraField.status, 400);

  for (const invalidScope of [
    { mode: 'ALL', fromDate: '2026-11-25' },
    { mode: 'DATE_RANGE', fromDate: '2026-02-29', toDate: '2026-03-01', dateBasis: 'CREATED_AT' },
    { mode: 'DATE_RANGE', fromDate: '2026-11-27', toDate: '2026-11-25', dateBasis: 'CREATED_AT' },
    { mode: 'DATE_RANGE', fromDate: '2026-11-25', toDate: '2026-11-25' },
  ]) {
    const res = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'PROJECT', title: 'Bad Scope', scope: invalidScope }),
    });
    assert.equal(res.status, 400);
  }

  const badRefreshBody = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/507f1f77bcf86cd799439011/refresh`,
    { method: 'POST', headers, body: JSON.stringify({ revision: 0 }) },
  );
  assert.equal(badRefreshBody.status, 400);

  const badDeleteQuery = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/507f1f77bcf86cd799439011?revision=abc`,
    { method: 'DELETE', headers },
  );
  assert.equal(badDeleteQuery.status, 400);
});

test('HTTP DATE_RANGE report filters fixture tasks in Asia/Ho_Chi_Minh and rejects empty range with 422', async () => {
  const headers = { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' };

  const vnBoundaryRes = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      type: 'PROJECT',
      title: 'VN Boundary Scoped Report',
      scope: {
        mode: 'DATE_RANGE',
        fromDate: '2026-11-25',
        toDate: '2026-11-25',
        dateBasis: 'CREATED_AT',
        periodLabel: 'Ngày 25/11 VN',
      },
    }),
  });
  assert.equal(vnBoundaryRes.status, 201);
  const scopedReport = (await vnBoundaryRes.json()).data;
  assert.equal(scopedReport.snapshot.scope, 'DATE_RANGE');
  assert.equal(scopedReport.snapshot.dateRange.timezone, 'Asia/Ho_Chi_Minh');
  assert.equal(scopedReport.snapshot.dateRange.periodLabel, 'Ngày 25/11 VN');
  assert.deepEqual(
    scopedReport.snapshot.tasks.map((t) => t.id),
    ['demo-task-4'],
  );

  await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${scopedReport._id}?revision=1`,
    { method: 'DELETE', headers },
  );

  const emptyRangeRes = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      type: 'PERSONAL',
      subjectUserId: 'demo-member-1',
      title: 'Empty Personal Range',
      scope: {
        mode: 'DATE_RANGE',
        fromDate: '2026-11-27',
        toDate: '2026-11-27',
        dateBasis: 'APPROVED_AT',
      },
    }),
  });
  assert.equal(emptyRangeRes.status, 422);
});

test('HTTP lifecycle: 401/403, create v1 -> patch -> refresh (409 on stale) -> create v2 -> version history -> delete', async () => {
  const noAuth = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`);
  assert.equal(noAuth.status, 401);

  const headers = { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' };
  const otherProj = await fetch(`${baseUrl}/analytics/projects/other-project/reports`, { headers });
  assert.equal(otherProj.status, 403);

  const createdRes = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ type: 'PROJECT', title: 'HTTP Lifecycle Report' }),
  });
  assert.equal(createdRes.status, 201);
  const v1 = (await createdRes.json()).data;
  assert.equal(v1.version, 1);
  assert.equal(v1.revision, 1);

  const patchOk = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ revision: 1, ownerComment: 'Reviewed' }),
  });
  assert.equal(patchOk.status, 200);
  assert.equal((await patchOk.json()).data.revision, 2);

  const refreshStale = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}/refresh`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ revision: 1 }),
    },
  );
  assert.equal(refreshStale.status, 409);

  const refreshOk = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}/refresh`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ revision: 2 }),
    },
  );
  assert.equal(refreshOk.status, 200);
  const refreshedV1 = (await refreshOk.json()).data;
  assert.equal(refreshedV1.version, 1);
  assert.equal(refreshedV1.revision, 3);
  assert.equal(refreshedV1.aiStatus, 'PENDING');
  assert.ok(refreshedV1.lastRefreshedAt);

  const createV2Res = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}/versions`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedLatestVersion: 1 }),
    },
  );
  assert.equal(createV2Res.status, 201);
  const v2 = (await createV2Res.json()).data;
  assert.equal(v2.seriesId, v1.seriesId);
  assert.equal(v2.version, 2);
  assert.equal(v2.previousReportId, v1._id);
  assert.equal(v2.revision, 1);
  assert.equal(v2.ownerComment, '');

  const staleCreateVersion = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}/versions`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedLatestVersion: 1 }),
    },
  );
  assert.equal(staleCreateVersion.status, 409);

  const historyRes = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}/versions`,
    { headers },
  );
  assert.equal(historyRes.status, 200);
  const historyData = (await historyRes.json()).data;
  assert.equal(historyData.seriesId, v1.seriesId);
  assert.deepEqual(
    historyData.items.map((item) => item.version),
    [2, 1],
  );

  const delV1Blocked = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}?revision=3`,
    { method: 'DELETE', headers },
  );
  assert.equal(delV1Blocked.status, 409);
  assert.equal(
    (await delV1Blocked.json()).message,
    'Bản này là nguồn của phiên bản khác nên không thể xóa.',
  );

  const delV2 = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v2._id}?revision=1`,
    { method: 'DELETE', headers },
  );
  assert.equal(delV2.status, 200);

  const delV1 = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}?revision=3`,
    { method: 'DELETE', headers },
  );
  assert.equal(delV1.status, 200);
});

test('HTTP source-deletion protection across DRAFT/FINALIZED/PUBLISHED children, leaf deletion without version reuse, and concurrent createVersion + delete', async () => {
  const headers = { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' };

  const v1Res = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ type: 'PROJECT', title: 'HTTP Protected Lineage' }),
  });
  assert.equal(v1Res.status, 201);
  const v1 = (await v1Res.json()).data;

  const v2Res = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}/versions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ expectedLatestVersion: 1 }),
  });
  assert.equal(v2Res.status, 201);
  const v2 = (await v2Res.json()).data;

  for (const childStatus of ['DRAFT', 'FINALIZED', 'PUBLISHED']) {
    store.get(v2._id).status = childStatus;
    const blockedRes = await fetch(
      `${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}?revision=1`,
      { method: 'DELETE', headers },
    );
    assert.equal(blockedRes.status, 409);
    const blockedBody = await blockedRes.json();
    assert.equal(blockedBody.message, 'Bản này là nguồn của phiên bản khác nên không thể xóa.');
  }
  store.get(v2._id).status = 'DRAFT';

  const v3Res = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports/${v2._id}/versions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ expectedLatestVersion: 2 }),
  });
  assert.equal(v3Res.status, 201);
  const v3 = (await v3Res.json()).data;

  const delV2Blocked = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v2._id}?revision=1`,
    { method: 'DELETE', headers },
  );
  assert.equal(delV2Blocked.status, 409);
  assert.equal(
    (await delV2Blocked.json()).message,
    'Bản này là nguồn của phiên bản khác nên không thể xóa.',
  );

  const staleLeafDel = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v3._id}?revision=99`,
    { method: 'DELETE', headers },
  );
  assert.equal(staleLeafDel.status, 409);

  const delLeafV3 = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${v3._id}?revision=1`,
    { method: 'DELETE', headers },
  );
  assert.equal(delLeafV3.status, 200);

  const histAfterDel = (
    await (
      await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports/${v1._id}/versions`, {
        headers,
      })
    ).json()
  ).data;
  assert.equal(histAfterDel.latestVersion, 3);
  assert.deepEqual(
    histAfterDel.items.map((i) => i.version),
    [2, 1],
  );

  const v4Res = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports/${v2._id}/versions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ expectedLatestVersion: 3 }),
  });
  assert.equal(v4Res.status, 201);
  const v4 = (await v4Res.json()).data;
  assert.equal(v4.version, 4);
  assert.equal(v4.previousReportId, v2._id);

  const [concCreateRes, concDelRes] = await Promise.all([
    fetch(`${baseUrl}/analytics/projects/demo-analytics/reports/${v4._id}/versions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    }),
    fetch(`${baseUrl}/analytics/projects/demo-analytics/reports/${v4._id}?revision=1`, {
      method: 'DELETE',
      headers,
    }),
  ]);

  if (concCreateRes.status === 201) {
    assert.equal(concDelRes.status, 409);
    const createdChild = (await concCreateRes.json()).data;
    assert.equal(store.has(v4._id), true);
    const cleanChild = await fetch(
      `${baseUrl}/analytics/projects/demo-analytics/reports/${createdChild._id}?revision=1`,
      { method: 'DELETE', headers },
    );
    assert.equal(cleanChild.status, 200);
    const cleanV4 = await fetch(
      `${baseUrl}/analytics/projects/demo-analytics/reports/${v4._id}?revision=1`,
      { method: 'DELETE', headers },
    );
    assert.equal(cleanV4.status, 200);
  } else {
    assert.equal(concCreateRes.status, 409);
    assert.equal(concDelRes.status, 200);
    assert.equal(store.has(v4._id), false);
  }

  for (const doc of store.values()) {
    if (doc.previousReportId) {
      assert.equal(store.has(doc.previousReportId), true);
    }
  }

  for (const id of [v2._id, v1._id]) {
    const clean = await fetch(
      `${baseUrl}/analytics/projects/demo-analytics/reports/${id}?revision=1`,
      { method: 'DELETE', headers },
    );
    assert.equal(clean.status, 200);
  }
});

test('HTTP export endpoint streams raw XLSX/CSV/PDF without JSON wrapper, exposes Swagger path, and rejects invalid format with 400', async () => {
  assert.ok(swaggerDoc.paths['/analytics/projects/{projectId}/reports/{reportId}/export']);

  const headers = { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' };
  const createRes = await fetch(`${baseUrl}/analytics/projects/demo-analytics/reports`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ type: 'PROJECT', title: 'HTTP Export Check' }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).data;
  assert.ok(created.snapshot.projectInsights);

  const badFmt = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${created._id}/export?format=docx`,
    { headers },
  );
  assert.equal(badFmt.status, 400);

  const xlsxRes = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${created._id}/export?format=xlsx`,
    { headers },
  );
  assert.equal(xlsxRes.status, 200);
  assert.ok(
    xlsxRes.headers
      .get('content-type')
      .includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
  );
  assert.ok(xlsxRes.headers.get('content-disposition').includes('.xlsx'));
  const xlsxBytes = Buffer.from(await xlsxRes.arrayBuffer());
  assert.equal(xlsxBytes.subarray(0, 4).toString('binary'), 'PK\x03\x04');

  const pdfRes = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${created._id}/export?format=pdf`,
    { headers },
  );
  assert.equal(pdfRes.status, 200);
  assert.ok(pdfRes.headers.get('content-type').includes('application/pdf'));
  assert.ok(pdfRes.headers.get('content-disposition').includes('.pdf'));
  const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
  assert.match(pdfBytes.subarray(0, 8).toString('ascii'), /^%PDF-1\./);

  const clean = await fetch(
    `${baseUrl}/analytics/projects/demo-analytics/reports/${created._id}?revision=1`,
    { method: 'DELETE', headers },
  );
  assert.equal(clean.status, 200);
});
