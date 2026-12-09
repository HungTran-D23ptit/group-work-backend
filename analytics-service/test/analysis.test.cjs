const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  taskScore,
  calculateOverview,
  isValidCalendarDate,
  resolveVietnamDateRangeBounds,
  filterTasksByReportScope,
} = require('../dist/modules/analysis/analysis.calculator');

const due = '2026-11-20T10:00:00Z';

test('late penalties respect exact boundaries and cap at 40 percent', () => {
  for (const [hours, score] of [
    [-1, 10],
    [0, 10],
    [0.01, 9],
    [24, 9],
    [24.01, 8],
    [48, 8],
    [48.01, 7],
    [72, 7],
    [72.01, 6],
    [1000, 6],
  ]) {
    assert.equal(taskScore(new Date(Date.parse(due) + hours * 3600000).toISOString(), due), score);
  }
});

test('review delay is not overdue work; cancelled tasks excluded; missing evidence not zero', () => {
  const base = { assigneeId: 'u1', dueAt: due };
  const result = calculateOverview(
    [
      { ...base, id: 'a', status: 'IN_REVIEW' },
      { ...base, id: 'b', status: 'DONE' },
      { ...base, id: 'c', status: 'TODO' },
      { ...base, id: 'd', status: 'TODO', cancelled: true },
    ],
    Date.parse(due) + 1000,
  );
  assert.equal(result.total, 3);
  assert.equal(result.overdueUnsubmitted, 1);
  assert.equal(result.completionRate, 33.33);
  assert.equal(result.approvedTaskAverage, null);
  assert.equal(result.missingApprovedSubmissionCount, 1);
});

test('uses historical deadline of approved submission rather than changed current deadline', () => {
  const result = calculateOverview([
    {
      id: 'a',
      assigneeId: 'u',
      dueAt: '2026-12-30T00:00:00Z',
      status: 'DONE',
      approvedSubmission: { dueAt: due, submittedAt: '2026-11-21T16:00:00Z' },
    },
  ]);
  assert.equal(result.approvedTaskAverage, 8);
});

test('duplicate source tasks cannot inflate results', () => {
  const t = { id: 'a', assigneeId: 'u', dueAt: due, status: 'TODO' };
  assert.throws(() => calculateOverview([t, t]));
});

test('calendar date validation rejects non-existent dates and accepts leap day', () => {
  assert.equal(isValidCalendarDate('2026-02-29'), false);
  assert.equal(isValidCalendarDate('2026-11-31'), false);
  assert.equal(isValidCalendarDate('2026-13-01'), false);
  assert.equal(isValidCalendarDate('2026-00-10'), false);
  assert.equal(isValidCalendarDate('2024-02-29'), true);
  assert.throws(() => resolveVietnamDateRangeBounds('2026-11-26', '2026-11-25'));
  assert.throws(() => resolveVietnamDateRangeBounds('2026-02-29', '2026-03-01'));
});

test('Vietnam timezone single-day range includes exact [00:00:00.000+07:00, next-day 00:00:00.000+07:00)', () => {
  const tasks = [
    { id: 'before-vn-day', assigneeId: 'u1', status: 'TODO', dueAt: due, createdAt: '2026-11-24T16:59:59.999Z' },
    { id: 'start-vn-day', assigneeId: 'u1', status: 'TODO', dueAt: due, createdAt: '2026-11-24T17:00:00.000Z' },
    { id: 'end-vn-day', assigneeId: 'u1', status: 'TODO', dueAt: due, createdAt: '2026-11-25T16:59:59.999Z' },
    { id: 'after-vn-day', assigneeId: 'u1', status: 'TODO', dueAt: due, createdAt: '2026-11-25T17:00:00.000Z' },
    { id: 'cancelled-in-day', assigneeId: 'u1', status: 'TODO', dueAt: due, createdAt: '2026-11-25T02:00:00Z', cancelled: true },
  ];

  const { tasks: matched, dataQuality } = filterTasksByReportScope(tasks, {
    type: 'PROJECT',
    scope: {
      mode: 'DATE_RANGE',
      fromDate: '2026-11-25',
      toDate: '2026-11-25',
      dateBasis: 'CREATED_AT',
      timezone: 'Asia/Ho_Chi_Minh',
    },
  });

  assert.deepEqual(
    matched.map((t) => t.id),
    ['start-vn-day', 'end-vn-day'],
  );
  assert.equal(dataQuality.excludedByMissingBasisCount, 0);
});

test('SUBMITTED_AT and APPROVED_AT never infer missing timestamps and report missing basis accurately', () => {
  const tasks = [
    {
      id: 'done-no-approved-at',
      assigneeId: 'u1',
      status: 'DONE',
      dueAt: due,
      approvedSubmission: {
        submittedAt: '2026-11-25T08:00:00Z',
        dueAt: due,
      },
    },
    {
      id: 'done-with-approved-at',
      assigneeId: 'u2',
      status: 'DONE',
      dueAt: due,
      approvedSubmission: {
        submittedAt: '2026-11-24T08:00:00Z',
        dueAt: due,
        approvedAt: '2026-11-25T09:00:00Z',
      },
    },
    {
      id: 'review-with-current',
      assigneeId: 'u1',
      status: 'IN_REVIEW',
      dueAt: due,
      currentSubmission: { submittedAt: '2026-11-25T10:00:00Z' },
    },
    {
      id: 'review-missing-current',
      assigneeId: 'u1',
      status: 'IN_REVIEW',
      dueAt: due,
    },
    {
      id: 'in-progress-unsubmitted',
      assigneeId: 'u1',
      status: 'IN_PROGRESS',
      dueAt: due,
    },
  ];

  const approvedFilter = filterTasksByReportScope(tasks, {
    type: 'PROJECT',
    scope: {
      mode: 'DATE_RANGE',
      fromDate: '2026-11-25',
      toDate: '2026-11-25',
      dateBasis: 'APPROVED_AT',
      timezone: 'Asia/Ho_Chi_Minh',
    },
  });
  assert.deepEqual(
    approvedFilter.tasks.map((t) => t.id),
    ['done-with-approved-at'],
  );
  assert.deepEqual(approvedFilter.dataQuality.excludedByMissingBasisTaskIds, ['done-no-approved-at']);

  const personalSubmittedFilter = filterTasksByReportScope(tasks, {
    type: 'PERSONAL',
    subjectUserId: 'u1',
    scope: {
      mode: 'DATE_RANGE',
      fromDate: '2026-11-25',
      toDate: '2026-11-25',
      dateBasis: 'SUBMITTED_AT',
      timezone: 'Asia/Ho_Chi_Minh',
    },
  });
  assert.deepEqual(
    personalSubmittedFilter.tasks.map((t) => t.id),
    ['done-no-approved-at', 'review-with-current'],
  );
  assert.deepEqual(personalSubmittedFilter.dataQuality.excludedByMissingBasisTaskIds, ['review-missing-current']);
});

test('one minute overdue is not rounded up to a tenth of a day', () => {
  const { calculateProjectInsights } = require('../dist/modules/analysis/analysis.calculator');
  const now = Date.parse('2026-11-30T03:00:00Z');
  const result = calculateProjectInsights([{ id: 'short-late', assigneeId: 'u', status: 'IN_PROGRESS', dueAt: new Date(now - 60000).toISOString() }], now);
  assert.equal(result.urgentTasks[0].overdueDays, 0);
  assert.equal(result.urgentTasks[0].overdueHours, 0.02);
});

test('reading legacy demo snapshots never injects current fixture metadata', () => {
  const { ReportsExportService } = require('../dist/modules/reports/services/reports-export.service');
  const task = { id: 'demo-task-1', assigneeId: 'u', status: 'IN_PROGRESS', dueAt: '2026-11-30T03:00:00Z' };
  for (const status of ['DRAFT', 'FINALIZED', 'PUBLISHED']) {
    const report = { type: 'PROJECT', status, snapshot: { dataSource: 'DEVELOPMENT_FIXTURE', tasks: [task], overview: calculateOverview([task], Date.parse('2026-11-29T03:00:00Z')) } };
    const before = JSON.stringify(report);
    const result = new ReportsExportService().ensureEnrichedSnapshot(report);
    assert.equal(JSON.stringify(report), before);
    assert.deepEqual(result.snapshot.tasks, [task]);
    assert.equal(result.snapshot.tasks[0].title, undefined);
  }
});
