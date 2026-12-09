const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { ReportsService } = require('../dist/modules/reports/services/reports.service');
const { ReportsRepository } = require('../dist/modules/reports/repositories/reports.repository');
const { ReportsExportService } = require('../dist/modules/reports/services/reports-export.service');
const { ReportSchema } = require('../dist/modules/reports/schemas/report.schema');
const { buildTaskTraces, mapWorkTasks } = require('../dist/modules/analysis/board-task.source');
const { validateSourceTasks } = require('../dist/modules/analysis/analysis.calculator');
const { xlsxText } = require('./helpers/xlsx-text.cjs');

const owner = { id: 'owner-1', accountRole: 'USER' };
const memberA = { id: 'm-a', accountRole: 'USER' };
const memberB = { id: 'm-b', accountRole: 'USER' };
const reportId = '507f1f77bcf86cd799439031';
const OWNER_PERMS = [
  'analytics.view', 'report.create', 'report.read.all', 'report.read.draft', 'report.update',
  'report.delete', 'report.finalize', 'report.publish', 'report.export', 'report.share',
];
const MEMBER_PERMS = ['analytics.view', 'report.read.own', 'report.read.project'];

const overview = {
  total: 2, done: 1, completionRate: 50, inProgress: 1, overdueUnsubmitted: 0,
  byStatus: { BACKLOG: 0, TODO: 0, IN_PROGRESS: 1, IN_REVIEW: 0, DONE: 1 },
  scoredTaskCount: 1, missingApprovedSubmissionCount: 0, approvedTaskAverage: 10,
  computedAt: '2026-11-28T00:00:00.000Z',
};

function baseReport(overrides = {}) {
  return {
    _id: reportId, projectId: 'p', seriesId: 's1', version: 1, previousReportId: null,
    type: 'PROJECT', title: 'Báo cáo tuần', status: 'DRAFT', createdBy: owner.id,
    snapshot: {
      scope: 'ALL', dataSource: 'BOARD', overview,
      tasks: [
        {
          id: 't1', title: 'API', assigneeId: 'm-a', status: 'DONE', dueAt: '2026-11-25T10:00:00Z',
          createdAt: '2026-11-20T02:00:00Z',
          approvedSubmission: { submittedAt: '2026-11-25T09:00:00Z', dueAt: '2026-11-25T10:00:00Z', approvedAt: '2026-11-25T12:00:00Z' },
          trace: { evidenceCount: 2, approvedEvidenceCount: 1 },
        },
        {
          id: 't2', title: 'UI', assigneeId: 'm-b', status: 'IN_PROGRESS', dueAt: '2026-12-05T10:00:00Z',
          createdAt: '2026-11-21T02:00:00Z',
          trace: { evidenceCount: 0, approvedEvidenceCount: 0 },
        },
      ],
    },
    auditEvents: [], revision: 1, ownerComment: '', aiStatus: 'PENDING', lastRefreshedAt: null,
    viewerGrants: [], memberComments: [], finalizedAt: null, finalizedBy: null, publishedAt: null, publishedBy: null,
    ...overrides,
  };
}

function fakeModel(store) {
  const matches = (doc, f) => Object.entries(f).every(([k, v]) => String(doc[k]) === String(v));
  return {
    findOne: (filter) => ({ lean: async () => { const d = [...store.values()].find((x) => matches(x, filter)); return d ? structuredClone(d) : null; } }),
    findOneAndUpdate: (filter, update) => ({
      lean: async () => {
        const doc = [...store.values()].find((x) => matches(x, filter));
        if (!doc) return null;
        Object.assign(doc, structuredClone(update.$set));
        doc.revision += update.$inc.revision;
        doc.auditEvents.push(structuredClone(update.$push.auditEvents));
        return structuredClone(doc);
      },
    }),
  };
}

function access(perms) {
  return {
    resolve: async () => ({ mode: 'integrated', permissions: perms }),
    require: async (_u, _p, perm) => {
      if (!perms.includes(perm)) { const e = new Error('Forbidden'); e.status = 403; throw e; }
      return { mode: 'integrated', permissions: perms };
    },
  };
}

function setup(report = baseReport()) {
  const store = new Map([[reportId, structuredClone(report)]]);
  const repo = new ReportsRepository(fakeModel(store));
  const source = { tasks: async () => [] };
  return {
    store,
    owner: new ReportsService(repo, access(OWNER_PERMS), source),
    member: new ReportsService(repo, access(MEMBER_PERMS), source),
  };
}

test('65: Owner finalizes a DRAFT atomically with audit; wrong status, stale revision and missing permission are rejected', async () => {
  const { store, owner: svc, member } = setup();
  await assert.rejects(() => member.finalize('p', reportId, 1, memberA), (e) => e.status === 403);
  await assert.rejects(() => svc.finalize('p', reportId, 9, owner), (e) => e.status === 409);
  const res = await svc.finalize('p', reportId, 1, owner);
  assert.equal(res.status, 'FINALIZED');
  assert.equal(res.revision, 2);
  const doc = store.get(reportId);
  assert.equal(doc.finalizedBy, owner.id);
  assert.ok(doc.finalizedAt);
  assert.equal(doc.auditEvents.at(-1).action, 'FINALIZE');
  assert.deepEqual(doc.auditEvents.at(-1).changes, { fromStatus: 'DRAFT', toStatus: 'FINALIZED' });
  await assert.rejects(() => svc.finalize('p', reportId, 2, owner), (e) => e.status === 409);
  await assert.rejects(() => svc.upsertMemberComment('p', reportId, 'm-a', 2, 'x', owner), (e) => e.status === 409);
  await assert.rejects(() => svc.finalize('p', 'not-an-id', 1, owner), (e) => e.status === 404);
});

test('67: publish requires FINALIZED first, then members read the published project report per permission', async () => {
  const { store, owner: svc, member } = setup();
  await assert.rejects(() => svc.publish('p', reportId, 1, owner), (e) => e.status === 409 && /chốt/.test(e.message));
  await assert.rejects(() => member.detail('p', reportId, memberA), (e) => e.status === 404);

  await svc.upsertMemberComment('p', reportId, 'm-a', 1, '  Làm tốt phần API  ', owner);
  await svc.upsertMemberComment('p', reportId, 'm-b', 2, 'Cần đẩy nhanh UI', owner);
  await svc.finalize('p', reportId, 3, owner);
  await assert.rejects(() => member.publish('p', reportId, 4, memberA), (e) => e.status === 403);
  const res = await svc.publish('p', reportId, 4, owner);
  assert.equal(res.status, 'PUBLISHED');
  assert.ok(res.publishedAt && res.finalizedAt);
  assert.equal(store.get(reportId).publishedBy, owner.id);
  assert.equal(store.get(reportId).auditEvents.at(-1).action, 'PUBLISH');
  await assert.rejects(() => svc.publish('p', reportId, 5, owner), (e) => e.status === 409);

  const viewA = await member.detail('p', reportId, memberA);
  assert.equal(viewA.snapshot, undefined);
  assert.equal(viewA.memberComments, undefined);
  assert.equal(viewA.myMemberComment.content, 'Làm tốt phần API');
  assert.ok(viewA.publishedAt);
  const viewB = await member.detail('p', reportId, memberB);
  assert.equal(viewB.myMemberComment.content, 'Cần đẩy nhanh UI');

  const full = await svc.detail('p', reportId, owner);
  assert.equal(full.memberComments.length, 2);
});

test('64: per-member comments validate type, member and revision; empty content clears; history kept in audit', async () => {
  const personal = setup(baseReport({ type: 'PERSONAL', subjectUserId: 'm-a' }));
  await assert.rejects(() => personal.owner.upsertMemberComment('p', reportId, 'm-a', 1, 'x', owner), (e) => e.status === 400);

  const { store, owner: svc, member } = setup();
  await assert.rejects(() => member.upsertMemberComment('p', reportId, 'm-a', 1, 'x', memberA), (e) => e.status === 403);
  await assert.rejects(() => svc.upsertMemberComment('p', reportId, 'stranger', 1, 'x', owner), (e) => e.status === 400);
  await assert.rejects(() => svc.upsertMemberComment('p', reportId, '   ', 1, 'x', owner), (e) => e.status === 400);
  await assert.rejects(() => svc.upsertMemberComment('p', reportId, 'm-a', 7, 'x', owner), (e) => e.status === 409);

  let r = await svc.upsertMemberComment('p', reportId, 'm-a', 1, 'Lần 1', owner);
  assert.equal(r.revision, 2);
  r = await svc.upsertMemberComment('p', reportId, 'm-a', 2, 'Lần 2', owner);
  assert.deepEqual(r.memberComments.map((c) => [c.memberId, c.content, c.updatedBy]), [['m-a', 'Lần 2', owner.id]]);
  r = await svc.upsertMemberComment('p', reportId, 'm-a', 3, '', owner);
  assert.deepEqual(r.memberComments, []);
  const audit = store.get(reportId).auditEvents.filter((e) => e.action === 'MEMBER_COMMENT');
  assert.deepEqual(audit.map((e) => e.changes.memberComment), ['Lần 1', 'Lần 2', '']);
});

test('63: evidences become per-task trace (time tracking dropped); failures are flagged, not fabricated', () => {
  const traces = buildTaskTraces(
    [
      { taskId: 't1', status: 'APPROVED' },
      { taskId: 't1', status: 'SUBMITTED' },
      { taskId: 't1', status: 'WITHDRAWN' },
      { taskId: 't1', status: 'REPLACED' },
      { taskId: 't3', status: 'NEEDS_SUPPLEMENT' },
    ],
  );
  assert.deepEqual(traces.get('t1'), { evidenceCount: 2, approvedEvidenceCount: 1 });
  assert.equal(traces.get('t2'), undefined);
  assert.deepEqual(traces.get('t3'), { evidenceCount: 1, approvedEvidenceCount: 0 });

  const rawTasks = [
    { _id: 't1', status: 'IN_PROGRESS', dueDate: new Date('2026-12-01T00:00:00Z'), assigneeId: 'u1' },
    { _id: 't2', status: 'TODO', dueDate: new Date('2026-12-01T00:00:00Z'), assigneeId: 'u2' },
  ];
  const withTrace = mapWorkTasks(rawTasks, [], traces);
  assert.equal(withTrace.tasks[0].trace.evidenceCount, 2);
  assert.deepEqual(withTrace.tasks[1].trace, { evidenceCount: 0, approvedEvidenceCount: 0 });
  assert.equal(withTrace.sourceQuality.traceUnavailable, undefined);

  const failed = mapWorkTasks(rawTasks, [], null);
  assert.equal(failed.tasks[0].trace, undefined);
  assert.equal(failed.sourceQuality.traceUnavailable, true);

  const legacy = mapWorkTasks(rawTasks, []);
  assert.equal(legacy.tasks[0].trace, undefined);
  assert.equal(legacy.sourceQuality.traceUnavailable, undefined);

  const validated = validateSourceTasks(withTrace.tasks);
  assert.deepEqual(validated[0].trace, withTrace.tasks[0].trace);
  assert.throws(() => validateSourceTasks([{ ...withTrace.tasks[0], trace: { ...withTrace.tasks[0].trace, evidenceCount: -1 } }]));
  assert.throws(() => validateSourceTasks([{ ...withTrace.tasks[0], trace: 'x' }]));
});

test('task detail: description, checklist and linked project requirements flow from Board into the snapshot', () => {
  const rawTasks = [
    {
      _id: 't1', status: 'IN_PROGRESS', dueDate: new Date('2026-12-01T00:00:00Z'), assigneeId: 'u1',
      description: '  Làm màn hình đăng nhập  ',
      checklistItems: [{ title: 'Form', completed: true }, { title: 'Validate' }, { title: '  ' }],
      linkedRequirements: [{ code: 'REQ-001', title: 'Đăng nhập bằng email' }, { code: null, title: 'Bảo mật' }, { title: '' }],
    },
    { _id: 't2', status: 'TODO', dueDate: new Date('2026-12-01T00:00:00Z'), assigneeId: 'u2' },
  ];
  const { tasks } = mapWorkTasks(rawTasks, []);
  assert.equal(tasks[0].note, 'Làm màn hình đăng nhập');
  assert.deepEqual(tasks[0].checklist, [{ title: 'Form', done: true }, { title: 'Validate', done: false }]);
  assert.deepEqual(tasks[0].requirements, ['REQ-001 · Đăng nhập bằng email', 'Bảo mật']);
  assert.equal(tasks[1].note, undefined);
  assert.equal(tasks[1].checklist, undefined);

  const validated = validateSourceTasks(tasks);
  assert.deepEqual(validated[0].checklist, tasks[0].checklist);
  assert.throws(() => validateSourceTasks([{ ...tasks[0], checklist: [{ title: 'x' }] }]));
});

test('exports show member and project names captured in the snapshot instead of raw IDs', () => {
  const report = baseReport({ snapshot: { ...baseReport().snapshot, projectName: 'Dự án quản lý công việc', memberNames: { 'm-a': 'Nguyễn Văn A' } } });
  const text = xlsxText(new ReportsExportService().generateExportFile({ report, format: 'xlsx', canReadAllDetails: true }).buffer);
  assert.match(text, /Dự án quản lý công việc/);
  assert.match(text, /Nguyễn Văn A/);
  assert.match(text, /m-b/);
});

test('63/64/65/67: schema stores trace, member comments and lifecycle timestamps; exports include them with redaction', () => {
  const Model = mongoose.models.ReportWorkflowCheck || mongoose.model('ReportWorkflowCheck', ReportSchema);
  const doc = new Model({
    ...baseReport({
      status: 'PUBLISHED',
      memberComments: [{ memberId: 'm-a', content: 'Làm tốt phần API', updatedBy: owner.id, updatedAt: new Date('2026-11-28T03:00:00Z') }],
      finalizedAt: new Date('2026-11-28T04:00:00Z'), finalizedBy: owner.id,
      publishedAt: new Date('2026-11-28T05:00:00Z'), publishedBy: owner.id,
      auditEvents: [{ action: 'PUBLISH', actorId: owner.id, at: new Date(), revision: 3, changes: { fromStatus: 'FINALIZED', toStatus: 'PUBLISHED' } }],
    }),
    _id: undefined,
  });
  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.snapshot.tasks[0].trace.evidenceCount, 2);
  assert.equal(doc.memberComments[0].content, 'Làm tốt phần API');

  const report = baseReport({
    status: 'PUBLISHED',
    memberComments: [{ memberId: 'm-a', content: 'Làm tốt phần API', updatedBy: owner.id, updatedAt: new Date('2026-11-28T03:00:00Z') }],
    finalizedAt: new Date('2026-11-28T04:00:00Z'),
    publishedAt: new Date('2026-11-28T05:00:00Z'),
  });
  const exporter = new ReportsExportService();
  const csv = xlsxText(exporter.generateExportFile({ report, format: 'xlsx', canReadAllDetails: true }).buffer);
  assert.doesNotMatch(csv, /Giờ ghi nhận|bấm giờ/i);
  assert.match(csv, /Minh chứng \(duyệt\/tổng\)/);
  assert.match(csv, /1\/2/);
  assert.match(csv, /Làm tốt phần API/);
  assert.match(csv, /Thời điểm công bố/);

  const redacted = xlsxText(exporter.generateExportFile({ report, format: 'xlsx', canReadAllDetails: false }).buffer);
  assert.doesNotMatch(redacted, /Làm tốt phần API/);

  const xlsx = exporter.generateExportFile({ report, format: 'xlsx', canReadAllDetails: true }).buffer;
  assert.equal(xlsx.subarray(0, 2).toString(), 'PK');
  const pdf = exporter.generateExportFile({ report, format: 'pdf', canReadAllDetails: true }).buffer;
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');

  const personal = baseReport({ type: 'PERSONAL', subjectUserId: 'm-a' });
  const pcsv = xlsxText(exporter.generateExportFile({ report: personal, format: 'xlsx', canReadAllDetails: true }).buffer);
  assert.match(pcsv, /Minh chứng đã được duyệt/);
  assert.equal(exporter.generateExportFile({ report: personal, format: 'pdf', canReadAllDetails: true }).buffer.subarray(0, 5).toString(), '%PDF-');
});

test('share: Owner grants/revokes viewers on a PERSONAL report; shared viewers read it only once published', async () => {
  const personal = baseReport({ type: 'PERSONAL', subjectUserId: 'm-a' });
  const { store, owner: svc, member } = setup(personal);
  const viewerB = { id: 'm-b', accountRole: 'USER' };
  const viewerC = { id: 'm-c', accountRole: 'USER' };
  const VIEWER_PERMS = ['analytics.view', 'report.read.shared'];
  const repo = new ReportsRepository(fakeModel(store));
  const viewer = new ReportsService(repo, access(VIEWER_PERMS), { tasks: async () => [] });

  await assert.rejects(() => member.shareReport('p', reportId, 1, ['m-b'], memberA), (e) => e.status === 403);
  await assert.rejects(() => svc.shareReport('p', reportId, 9, ['m-b'], owner), (e) => e.status === 409);
  await assert.rejects(() => svc.shareReport('p', reportId, 1, ['  '], owner), (e) => e.status === 400);

  const res = await svc.shareReport('p', reportId, 1, ['m-b', ' m-b ', 'm-a'], owner);
  assert.deepEqual(res.viewerGrants, ['m-b']);
  assert.equal(res.revision, 2);
  const audit = store.get(reportId).auditEvents.at(-1);
  assert.equal(audit.action, 'SHARE');
  assert.deepEqual(audit.changes.viewerIds, ['m-b']);

  await assert.rejects(() => viewer.detail('p', reportId, viewerB), (e) => e.status === 404);
  store.get(reportId).status = 'PUBLISHED';
  assert.equal((await viewer.detail('p', reportId, viewerB)).subjectUserId, 'm-a');
  await assert.rejects(() => viewer.detail('p', reportId, viewerC), (e) => e.status === 404);

  await svc.shareReport('p', reportId, 2, [], owner);
  await assert.rejects(() => viewer.detail('p', reportId, viewerB), (e) => e.status === 404);

  const project = setup();
  await assert.rejects(() => project.owner.shareReport('p', reportId, 1, ['m-b'], owner), (e) => e.status === 400);
});
