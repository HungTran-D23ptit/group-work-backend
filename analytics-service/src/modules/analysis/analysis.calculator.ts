export const TASK_STATUSES = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['URGENT', 'HIGH', 'MEDIUM', 'LOW', 'NONE'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const URGENCY_TYPES = ['OVERDUE', 'DUE_SOON'] as const;
export type UrgencyType = (typeof URGENCY_TYPES)[number];

export const DUE_SOON_WINDOW_HOURS = 72;

export const DATE_BASES = ['CREATED_AT', 'SUBMITTED_AT', 'APPROVED_AT'] as const;
export type DateBasis = (typeof DATE_BASES)[number];

export const REPORT_TIMEZONE = 'Asia/Ho_Chi_Minh' as const;
const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface CurrentTaskSubmission {
  submittedAt: string;
  dueAt?: string;
}

export interface ApprovedTaskSubmission {
  submittedAt: string;
  dueAt: string;
  approvedAt?: string;
}

export interface TaskChecklistItem {
  title: string;
  done: boolean;
}

export interface TaskTrace {
  evidenceCount: number;
  approvedEvidenceCount: number;
}

const TASK_TRACE_KEYS = ['evidenceCount', 'approvedEvidenceCount'] as const;

export interface AnalysisTask {
  id: string;
  title?: string;
  priority?: TaskPriority;
  requirements?: string[];
  note?: string;
  checklist?: TaskChecklistItem[];
  assigneeId: string;
  status: TaskStatus;
  dueAt: string;
  createdAt?: string;
  cancelled?: boolean;
  currentSubmission?: CurrentTaskSubmission;
  approvedSubmission?: ApprovedTaskSubmission;
  trace?: TaskTrace;
}

export interface OverviewMetrics {
  total: number;
  done: number;
  completionRate: number;
  inProgress: number;
  overdueUnsubmitted: number;
  byStatus: Record<TaskStatus, number>;
  scoredTaskCount: number;
  missingApprovedSubmissionCount: number;
  approvedTaskAverage: number | null;
  computedAt: string;
}

export const TIMELINESS_LABELS = [
  'ON_TIME',
  'LATE_0_24H',
  'LATE_24_48H',
  'LATE_48_72H',
  'LATE_OVER_72H',
  'AWAITING_REVIEW',
  'OVERDUE_UNSUBMITTED',
  'IN_PROGRESS_ON_TRACK',
  'MISSING_SUBMISSION_EVIDENCE',
] as const;
export type TimelinessLabel = (typeof TIMELINESS_LABELS)[number];

export interface ProjectReportSummaryMetrics {
  notStartedCount: number;
  inProgressOnlyCount: number;
  awaitingReviewCount: number;
  approvedOnTimeCount: number;
  approvedLateCount: number;
  overdueUnsubmittedCount: number;
  dueSoonCount: number;
  urgentActionCount: number;
  onTimeRateAmongScored: number | null;
  activeAssigneeCount: number;
  averageProcessingHours: number | null;
  averageReviewWaitHours: number | null;
}

export interface ProjectUrgentTaskItem {
  taskId: string;
  title: string | null;
  assigneeId: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: string;
  urgencyType: UrgencyType;
  overdueDays: number | null;
  overdueHours: number | null;
  remainingHours: number | null;
  requirements: string[];
  note: string | null;
  checklist: TaskChecklistItem[];
}

export interface ProjectMemberBreakdownItem {
  assigneeId: string;
  totalAssigned: number;
  doneCount: number;
  awaitingReviewCount: number;
  inProgressCount: number;
  notStartedCount: number;
  overdueUnsubmittedCount: number;
  approvedOnTimeCount: number;
  approvedLateCount: number;
  completionRate: number;
}

export interface ProjectReportInsights {
  summary: ProjectReportSummaryMetrics;
  urgentTasks: ProjectUrgentTaskItem[];
  memberBreakdown: ProjectMemberBreakdownItem[];
}

export interface PersonalPunctualityBuckets {
  onTimeCount: number;
  lateUpTo24hCount: number;
  late24To48hCount: number;
  late48To72hCount: number;
  lateOver72hCount: number;
  onTimeRate: number | null;
}

export interface PersonalTaskAssessmentItem {
  taskId: string;
  title: string | null;
  priority: TaskPriority;
  requirements: string[];
  note: string | null;
  checklist: TaskChecklistItem[];
  status: TaskStatus;
  createdAt: string | null;
  effectiveDueAt: string;
  submittedAt: string | null;
  approvedAt: string | null;
  lateHours: number | null;
  processingHours: number | null;
  reviewWaitHours: number | null;
  taskScore: number | null;
  timelinessLabel: TimelinessLabel;
}

export interface PersonalReportInsights {
  subjectUserId: string;
  punctuality: PersonalPunctualityBuckets;
  openTasksCount: number;
  awaitingReviewCount: number;
  inProgressOnlyCount: number;
  notStartedCount: number;
  overdueUnsubmittedCount: number;
  averageProcessingHours: number | null;
  averageReviewWaitHours: number | null;
  taskAssessments: PersonalTaskAssessmentItem[];
}

export interface DateRangeMetadata {
  fromDate: string;
  toDate: string;
  dateBasis: DateBasis;
  timezone: typeof REPORT_TIMEZONE;
  periodLabel?: string;
}

export type ReportScopeFilter =
  | { mode: 'ALL' }
  | ({ mode: 'DATE_RANGE' } & DateRangeMetadata);

export interface SnapshotDataQuality {
  missingCreatedAtCount: number;
  missingCurrentSubmissionCount: number;
  missingApprovedSubmissionCount: number;
  missingApprovedAtCount: number;
  excludedByMissingBasisCount: number;
  excludedByMissingBasisTaskIds: string[];
  sourceExcludedCount?: number;
  sourceExcludedTasks?: { taskId: string; reason: string }[];
  dueHistoryUnavailable?: boolean;
  traceUnavailable?: boolean;
}

const ISO_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):(\d{2}))$/;

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = CALENDAR_DATE_PATTERN.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  return true;
}

export function resolveVietnamDateRangeBounds(
  fromDate: string,
  toDate: string,
): {
  startInclusiveMs: number;
  endExclusiveMs: number;
  startInclusiveIso: string;
  endExclusiveIso: string;
} {
  if (!isValidCalendarDate(fromDate)) {
    throw new Error('Invalid fromDate; expected valid YYYY-MM-DD calendar date');
  }
  if (!isValidCalendarDate(toDate)) {
    throw new Error('Invalid toDate; expected valid YYYY-MM-DD calendar date');
  }
  if (fromDate > toDate) {
    throw new Error('fromDate must be earlier than or equal to toDate');
  }

  const [fromYear, fromMonth, fromDay] = fromDate.split('-').map(Number);
  const [toYear, toMonth, toDay] = toDate.split('-').map(Number);

  const startInclusiveMs = Date.UTC(fromYear, fromMonth - 1, fromDay) - VN_UTC_OFFSET_MS;
  const endExclusiveMs = Date.UTC(toYear, toMonth - 1, toDay + 1) - VN_UTC_OFFSET_MS;

  return {
    startInclusiveMs,
    endExclusiveMs,
    startInclusiveIso: new Date(startInclusiveMs).toISOString(),
    endExclusiveIso: new Date(endExclusiveMs).toISOString(),
  };
}

export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_TIMESTAMP_PATTERN.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[7] !== undefined ? Number(match[7]) : 0;
  const offsetMinute = match[8] !== undefined ? Number(match[8]) : 0;

  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (offsetHour > 23 || offsetMinute > 59) return false;

  return Number.isFinite(Date.parse(value));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateSourceTasks(raw: unknown): AnalysisTask[] {
  if (!Array.isArray(raw)) {
    throw new Error('Task source must be an array');
  }

  const seenIds = new Set<string>();
  const normalized: AnalysisTask[] = [];

  for (const item of raw) {
    if (!isPlainRecord(item)) {
      throw new Error('Each task record must be an object');
    }

    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const assigneeId = typeof item.assigneeId === 'string' ? item.assigneeId.trim() : '';
    const status = item.status;
    const dueAt = item.dueAt;

    if (!id || id.length > 120) {
      throw new Error('Task id must be a non-empty string up to 120 chars');
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate source task id: ${id}`);
    }
    seenIds.add(id);

    if (!assigneeId || assigneeId.length > 120) {
      throw new Error(`Task ${id} must have a valid assigneeId`);
    }
    if (typeof status !== 'string' || !(TASK_STATUSES as readonly string[]).includes(status)) {
      throw new Error(`Task ${id} has unsupported status`);
    }
    if (!isValidIsoTimestamp(dueAt)) {
      throw new Error(`Task ${id} has invalid dueAt ISO timestamp`);
    }
    if (item.createdAt !== undefined && item.createdAt !== null && !isValidIsoTimestamp(item.createdAt)) {
      throw new Error(`Task ${id} has invalid createdAt ISO timestamp`);
    }
    if (item.cancelled !== undefined && typeof item.cancelled !== 'boolean') {
      throw new Error(`Task ${id} has non-boolean cancelled flag`);
    }

    let title: string | undefined;
    if (item.title !== undefined && item.title !== null) {
      if (typeof item.title !== 'string' || item.title.length > 300) {
        throw new Error(`Task ${id} title must be a string up to 300 chars`);
      }
      const trimmedTitle = item.title.trim();
      if (trimmedTitle) title = trimmedTitle;
    }

    let priority: TaskPriority | undefined;
    if (item.priority !== undefined && item.priority !== null) {
      if (typeof item.priority !== 'string' || !(TASK_PRIORITIES as readonly string[]).includes(item.priority)) {
        throw new Error(`Task ${id} has unsupported priority`);
      }
      priority = item.priority as TaskPriority;
    }

    let requirements: string[] | undefined;
    if (item.requirements !== undefined && item.requirements !== null) {
      if (!Array.isArray(item.requirements) || item.requirements.length > 30) {
        throw new Error(`Task ${id} requirements must be an array up to 30 items`);
      }
      const cleanedReqs: string[] = [];
      for (const rawReq of item.requirements) {
        if (typeof rawReq !== 'string' || rawReq.length > 300) {
          throw new Error(`Task ${id} each requirement must be a string up to 300 chars`);
        }
        const trimmedReq = rawReq.trim();
        if (trimmedReq) cleanedReqs.push(trimmedReq);
      }
      if (cleanedReqs.length) requirements = cleanedReqs;
    }

    let note: string | undefined;
    if (item.note !== undefined && item.note !== null) {
      if (typeof item.note !== 'string' || item.note.length > 1000) {
        throw new Error(`Task ${id} note must be a string up to 1000 chars`);
      }
      const trimmedNote = item.note.trim();
      if (trimmedNote) note = trimmedNote;
    }

    let checklist: TaskChecklistItem[] | undefined;
    if (item.checklist !== undefined && item.checklist !== null) {
      if (!Array.isArray(item.checklist) || item.checklist.length > 50) {
        throw new Error(`Task ${id} checklist must be an array up to 50 items`);
      }
      const cleaned: TaskChecklistItem[] = [];
      for (const raw of item.checklist) {
        if (!isPlainRecord(raw) || typeof raw.title !== 'string' || raw.title.length > 300 || typeof raw.done !== 'boolean') {
          throw new Error(`Task ${id} checklist items need a title (up to 300 chars) and a done flag`);
        }
        const trimmed = raw.title.trim();
        if (trimmed) cleaned.push({ title: trimmed, done: raw.done });
      }
      if (cleaned.length) checklist = cleaned;
    }

    let currentSubmission: CurrentTaskSubmission | undefined;
    if (item.currentSubmission !== undefined && item.currentSubmission !== null) {
      if (!isPlainRecord(item.currentSubmission)) {
        throw new Error(`Task ${id} currentSubmission must be an object`);
      }
      const { submittedAt, dueAt: pendingDueAt } = item.currentSubmission;
      if (!isValidIsoTimestamp(submittedAt)) {
        throw new Error(`Task ${id} currentSubmission.submittedAt must be a valid ISO timestamp`);
      }
      if (pendingDueAt !== undefined && pendingDueAt !== null && !isValidIsoTimestamp(pendingDueAt)) {
        throw new Error(`Task ${id} currentSubmission.dueAt must be a valid ISO timestamp`);
      }
      currentSubmission = {
        submittedAt,
        ...(typeof pendingDueAt === 'string' ? { dueAt: pendingDueAt } : {}),
      };
    }

    let approvedSubmission: ApprovedTaskSubmission | undefined;
    if (item.approvedSubmission !== undefined && item.approvedSubmission !== null) {
      if (!isPlainRecord(item.approvedSubmission)) {
        throw new Error(`Task ${id} approvedSubmission must be an object`);
      }
      const { submittedAt, dueAt: submissionDueAt, approvedAt } = item.approvedSubmission;
      if (!isValidIsoTimestamp(submittedAt) || !isValidIsoTimestamp(submissionDueAt)) {
        throw new Error(`Task ${id} approvedSubmission requires valid submittedAt and dueAt ISO timestamps`);
      }
      if (approvedAt !== undefined && approvedAt !== null && !isValidIsoTimestamp(approvedAt)) {
        throw new Error(`Task ${id} approvedSubmission.approvedAt must be a valid ISO timestamp`);
      }
      approvedSubmission = {
        submittedAt,
        dueAt: submissionDueAt,
        ...(typeof approvedAt === 'string' ? { approvedAt } : {}),
      };
    }

    let trace: TaskTrace | undefined;
    if (item.trace !== undefined && item.trace !== null) {
      if (!isPlainRecord(item.trace)) {
        throw new Error(`Task ${id} trace must be an object`);
      }
      const rawTrace = item.trace;
      const values = TASK_TRACE_KEYS.map((key) => rawTrace[key]);
      if (values.some((v) => typeof v !== 'number' || !Number.isInteger(v) || v < 0)) {
        throw new Error(`Task ${id} trace values must be non-negative integers`);
      }
      trace = {
        evidenceCount: rawTrace.evidenceCount as number,
        approvedEvidenceCount: rawTrace.approvedEvidenceCount as number,
      };
    }

    normalized.push({
      id,
      ...(title ? { title } : {}),
      ...(priority ? { priority } : {}),
      ...(requirements ? { requirements } : {}),
      ...(note ? { note } : {}),
      ...(checklist ? { checklist } : {}),
      assigneeId,
      status: status as TaskStatus,
      dueAt,
      ...(typeof item.createdAt === 'string' ? { createdAt: item.createdAt } : {}),
      ...(item.cancelled !== undefined ? { cancelled: item.cancelled } : {}),
      ...(currentSubmission ? { currentSubmission } : {}),
      ...(approvedSubmission ? { approvedSubmission } : {}),
      ...(trace ? { trace } : {}),
    });
  }

  return normalized;
}

function resolveTaskBasisTimestamp(
  task: AnalysisTask,
  dateBasis: DateBasis,
): { timestamp?: string; expectedForStatus: boolean } {
  if (dateBasis === 'CREATED_AT') {
    return { timestamp: task.createdAt, expectedForStatus: true };
  }
  if (dateBasis === 'SUBMITTED_AT') {
    if (task.status === 'DONE') {
      return { timestamp: task.approvedSubmission?.submittedAt, expectedForStatus: true };
    }
    if (task.status === 'IN_REVIEW') {
      return { timestamp: task.currentSubmission?.submittedAt, expectedForStatus: true };
    }
    return { timestamp: undefined, expectedForStatus: false };
  }
  if (task.status === 'DONE') {
    return { timestamp: task.approvedSubmission?.approvedAt, expectedForStatus: true };
  }
  return { timestamp: undefined, expectedForStatus: false };
}

export function filterTasksByReportScope(
  validatedSource: AnalysisTask[],
  options: {
    type: 'PROJECT' | 'PERSONAL';
    subjectUserId?: string;
    scope: ReportScopeFilter;
  },
): { tasks: AnalysisTask[]; dataQuality: SnapshotDataQuality } {
  const candidates = validatedSource.filter(
    (task) => !task.cancelled && (options.type === 'PROJECT' || task.assigneeId === options.subjectUserId),
  );

  const missingCreatedAtCount = candidates.filter((t) => !t.createdAt).length;
  const missingCurrentSubmissionCount = candidates.filter(
    (t) => t.status === 'IN_REVIEW' && !t.currentSubmission?.submittedAt,
  ).length;
  const missingApprovedSubmissionCount = candidates.filter(
    (t) => t.status === 'DONE' && !t.approvedSubmission,
  ).length;
  const missingApprovedAtCount = candidates.filter(
    (t) => t.status === 'DONE' && Boolean(t.approvedSubmission) && !t.approvedSubmission?.approvedAt,
  ).length;

  if (options.scope.mode === 'ALL') {
    return {
      tasks: candidates,
      dataQuality: {
        missingCreatedAtCount,
        missingCurrentSubmissionCount,
        missingApprovedSubmissionCount,
        missingApprovedAtCount,
        excludedByMissingBasisCount: 0,
        excludedByMissingBasisTaskIds: [],
      },
    };
  }

  const { startInclusiveMs, endExclusiveMs } = resolveVietnamDateRangeBounds(
    options.scope.fromDate,
    options.scope.toDate,
  );

  const matched: AnalysisTask[] = [];
  const excludedByMissingBasisTaskIds: string[] = [];

  for (const task of candidates) {
    const { timestamp, expectedForStatus } = resolveTaskBasisTimestamp(task, options.scope.dateBasis);
    if (!timestamp) {
      if (expectedForStatus) {
        excludedByMissingBasisTaskIds.push(task.id);
      }
      continue;
    }

    const ms = Date.parse(timestamp);
    if (ms >= startInclusiveMs && ms < endExclusiveMs) {
      matched.push(task);
    }
  }

  return {
    tasks: matched,
    dataQuality: {
      missingCreatedAtCount,
      missingCurrentSubmissionCount,
      missingApprovedSubmissionCount,
      missingApprovedAtCount,
      excludedByMissingBasisCount: excludedByMissingBasisTaskIds.length,
      excludedByMissingBasisTaskIds,
    },
  };
}

export function taskScore(submittedAt: string, dueAt: string): number {
  if (!isValidIsoTimestamp(submittedAt) || !isValidIsoTimestamp(dueAt)) {
    throw new Error('Invalid timestamp');
  }
  const submitted = Date.parse(submittedAt);
  const due = Date.parse(dueAt);
  const hours = (submitted - due) / 3600000;
  return hours <= 0 ? 10 : hours <= 24 ? 9 : hours <= 48 ? 8 : hours <= 72 ? 7 : 6;
}

export function calculateOverview(source: AnalysisTask[], now = Date.now()): OverviewMetrics {
  const validated = validateSourceTasks(source);
  const tasks = validated.filter((t) => !t.cancelled);
  const done = tasks.filter((t) => t.status === 'DONE');
  const scored = done
    .filter((t) => t.approvedSubmission)
    .map((t) => taskScore(t.approvedSubmission!.submittedAt, t.approvedSubmission!.dueAt));

  const byStatus = {
    BACKLOG: tasks.filter((t) => t.status === 'BACKLOG').length,
    TODO: tasks.filter((t) => t.status === 'TODO').length,
    IN_PROGRESS: tasks.filter((t) => t.status === 'IN_PROGRESS').length,
    IN_REVIEW: tasks.filter((t) => t.status === 'IN_REVIEW').length,
    DONE: done.length,
  };

  return {
    total: tasks.length,
    done: done.length,
    completionRate: tasks.length ? Math.round((done.length / tasks.length) * 10000) / 100 : 0,
    inProgress: tasks.filter((t) => ['IN_PROGRESS', 'IN_REVIEW'].includes(t.status)).length,
    overdueUnsubmitted: tasks.filter(
      (t) => !['DONE', 'IN_REVIEW'].includes(t.status) && Date.parse(t.dueAt) < now,
    ).length,
    byStatus,
    scoredTaskCount: scored.length,
    missingApprovedSubmissionCount: done.length - scored.length,
    approvedTaskAverage: scored.length
      ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 100) / 100
      : null,
    computedAt: new Date(now).toISOString(),
  };
}

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function computeNonNegativeHours(startIso?: string | null, endIso?: string | null): number | null {
  if (!startIso || !endIso || !isValidIsoTimestamp(startIso) || !isValidIsoTimestamp(endIso)) {
    return null;
  }
  const diffHours = (Date.parse(endIso) - Date.parse(startIso)) / 3600000;
  return diffHours <= 0 ? 0 : roundTwoDecimals(diffHours);
}

function averageNumbers(values: number[]): number | null {
  if (!values.length) return null;
  return roundTwoDecimals(values.reduce((sum, v) => sum + v, 0) / values.length);
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  URGENT: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  NONE: 0,
};

export function evaluateTaskAssessment(
  task: AnalysisTask,
  referenceMs: number,
): PersonalTaskAssessmentItem {
  const title = task.title ?? null;
  const priority: TaskPriority = task.priority ?? 'NONE';
  const requirements = task.requirements ? [...task.requirements] : [];
  const note = task.note ?? null;
  const checklist = task.checklist ? task.checklist.map((item) => ({ ...item })) : [];
  const effectiveDueAt =
    task.approvedSubmission?.dueAt ?? task.currentSubmission?.dueAt ?? task.dueAt;
  const submittedAt =
    task.status === 'DONE'
      ? (task.approvedSubmission?.submittedAt ?? null)
      : task.status === 'IN_REVIEW'
        ? (task.currentSubmission?.submittedAt ?? null)
        : null;
  const approvedAt = task.status === 'DONE' ? (task.approvedSubmission?.approvedAt ?? null) : null;

  const processingHours = computeNonNegativeHours(task.createdAt ?? null, submittedAt);
  const reviewWaitHours = computeNonNegativeHours(submittedAt, approvedAt);

  if (task.status === 'DONE') {
    if (!task.approvedSubmission) {
      return {
        taskId: task.id,
        title,
        priority,
        requirements,
        note,
        checklist,
        status: task.status,
        createdAt: task.createdAt ?? null,
        effectiveDueAt,
        submittedAt: null,
        approvedAt: null,
        lateHours: null,
        processingHours: null,
        reviewWaitHours: null,
        taskScore: null,
        timelinessLabel: 'MISSING_SUBMISSION_EVIDENCE',
      };
    }

    const rawLateHours =
      (Date.parse(task.approvedSubmission.submittedAt) -
        Date.parse(task.approvedSubmission.dueAt)) /
      3600000;
    const lateHours = rawLateHours <= 0 ? 0 : roundTwoDecimals(rawLateHours);
    const score = taskScore(task.approvedSubmission.submittedAt, task.approvedSubmission.dueAt);
    const timelinessLabel: TimelinessLabel =
      rawLateHours <= 0
        ? 'ON_TIME'
        : rawLateHours <= 24
          ? 'LATE_0_24H'
          : rawLateHours <= 48
            ? 'LATE_24_48H'
            : rawLateHours <= 72
              ? 'LATE_48_72H'
              : 'LATE_OVER_72H';

    return {
      taskId: task.id,
      title,
      priority,
      requirements,
      note,
      checklist,
      status: task.status,
      createdAt: task.createdAt ?? null,
      effectiveDueAt,
      submittedAt,
      approvedAt,
      lateHours,
      processingHours,
      reviewWaitHours,
      taskScore: score,
      timelinessLabel,
    };
  }

  if (task.status === 'IN_REVIEW') {
    let lateHours: number | null = null;
    if (task.currentSubmission && isValidIsoTimestamp(effectiveDueAt)) {
      const rawLateHours =
        (Date.parse(task.currentSubmission.submittedAt) - Date.parse(effectiveDueAt)) / 3600000;
      lateHours = rawLateHours <= 0 ? 0 : roundTwoDecimals(rawLateHours);
    }
    return {
      taskId: task.id,
      title,
      priority,
      requirements,
      note,
      checklist,
      status: task.status,
      createdAt: task.createdAt ?? null,
      effectiveDueAt,
      submittedAt,
      approvedAt: null,
      lateHours,
      processingHours,
      reviewWaitHours: null,
      taskScore: null,
      timelinessLabel: 'AWAITING_REVIEW',
    };
  }

  const isOverdue = isValidIsoTimestamp(task.dueAt) && Date.parse(task.dueAt) < referenceMs;
  return {
    taskId: task.id,
    title,
    priority,
    requirements,
    note,
    checklist,
    status: task.status,
    createdAt: task.createdAt ?? null,
    effectiveDueAt: task.dueAt,
    submittedAt: null,
    approvedAt: null,
    lateHours: null,
    processingHours: null,
    reviewWaitHours: null,
    taskScore: null,
    timelinessLabel: isOverdue ? 'OVERDUE_UNSUBMITTED' : 'IN_PROGRESS_ON_TRACK',
  };
}

export function calculateProjectInsights(
  source: AnalysisTask[],
  referenceMs = Date.now(),
): ProjectReportInsights {
  const activeTasks = source.filter((t) => !t.cancelled);
  const assessments = activeTasks.map((t) => ({
    task: t,
    eval: evaluateTaskAssessment(t, referenceMs),
  }));

  let notStartedCount = 0;
  let inProgressOnlyCount = 0;
  let awaitingReviewCount = 0;
  let approvedOnTimeCount = 0;
  let approvedLateCount = 0;
  let overdueUnsubmittedCount = 0;
  let dueSoonCount = 0;
  const processingDurations: number[] = [];
  const reviewWaitDurations: number[] = [];
  const urgentTasks: ProjectUrgentTaskItem[] = [];

  const byMember = new Map<string, ProjectMemberBreakdownItem>();

  for (const { task, eval: ev } of assessments) {
    let member = byMember.get(task.assigneeId);
    if (!member) {
      member = {
        assigneeId: task.assigneeId,
        totalAssigned: 0,
        doneCount: 0,
        awaitingReviewCount: 0,
        inProgressCount: 0,
        notStartedCount: 0,
        overdueUnsubmittedCount: 0,
        approvedOnTimeCount: 0,
        approvedLateCount: 0,
        completionRate: 0,
      };
      byMember.set(task.assigneeId, member);
    }

    member.totalAssigned += 1;
    if (ev.processingHours !== null) processingDurations.push(ev.processingHours);
    if (ev.reviewWaitHours !== null) reviewWaitDurations.push(ev.reviewWaitHours);

    if (task.status === 'BACKLOG' || task.status === 'TODO') {
      notStartedCount += 1;
      member.notStartedCount += 1;
    } else if (task.status === 'IN_PROGRESS') {
      inProgressOnlyCount += 1;
      member.inProgressCount += 1;
    } else if (task.status === 'IN_REVIEW') {
      awaitingReviewCount += 1;
      member.awaitingReviewCount += 1;
    } else if (task.status === 'DONE') {
      member.doneCount += 1;
      if (ev.timelinessLabel === 'ON_TIME') {
        approvedOnTimeCount += 1;
        member.approvedOnTimeCount += 1;
      } else if (ev.taskScore !== null) {
        approvedLateCount += 1;
        member.approvedLateCount += 1;
      }
    }

    if (task.status !== 'DONE' && task.status !== 'IN_REVIEW' && isValidIsoTimestamp(task.dueAt)) {
      const dueMs = Date.parse(task.dueAt);
      if (dueMs < referenceMs) {
        overdueUnsubmittedCount += 1;
        member.overdueUnsubmittedCount += 1;
        const overdueHours = roundTwoDecimals((referenceMs - dueMs) / 3600000);
        const overdueDays = roundTwoDecimals((referenceMs - dueMs) / 86400000);
        urgentTasks.push({
          taskId: task.id,
          title: task.title ?? null,
          assigneeId: task.assigneeId,
          status: task.status,
          priority: task.priority ?? 'NONE',
          dueAt: task.dueAt,
          urgencyType: 'OVERDUE',
          overdueDays,
          overdueHours,
          remainingHours: null,
          requirements: task.requirements ? [...task.requirements] : [],
          note: task.note ?? null,
          checklist: task.checklist ? task.checklist.map((item) => ({ ...item })) : [],
        });
      } else if (dueMs - referenceMs <= DUE_SOON_WINDOW_HOURS * 3600000) {
        dueSoonCount += 1;
        urgentTasks.push({
          taskId: task.id,
          title: task.title ?? null,
          assigneeId: task.assigneeId,
          status: task.status,
          priority: task.priority ?? 'NONE',
          dueAt: task.dueAt,
          urgencyType: 'DUE_SOON',
          overdueDays: null,
          overdueHours: null,
          remainingHours: roundTwoDecimals((dueMs - referenceMs) / 3600000),
          requirements: task.requirements ? [...task.requirements] : [],
          note: task.note ?? null,
          checklist: task.checklist ? task.checklist.map((item) => ({ ...item })) : [],
        });
      }
    }
  }

  urgentTasks.sort((a, b) => {
    if (a.urgencyType !== b.urgencyType) {
      return a.urgencyType === 'OVERDUE' ? -1 : 1;
    }
    const prioDiff = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
    if (prioDiff !== 0) return prioDiff;
    if (a.urgencyType === 'OVERDUE') {
      return (b.overdueHours ?? 0) - (a.overdueHours ?? 0) || a.taskId.localeCompare(b.taskId);
    }
    return (a.remainingHours ?? 0) - (b.remainingHours ?? 0) || a.taskId.localeCompare(b.taskId);
  });

  const memberBreakdown = [...byMember.values()]
    .map((m) => ({
      ...m,
      completionRate: m.totalAssigned ? roundTwoDecimals((m.doneCount / m.totalAssigned) * 100) : 0,
    }))
    .sort(
      (a, b) => b.totalAssigned - a.totalAssigned || a.assigneeId.localeCompare(b.assigneeId),
    );

  const scoredCount = approvedOnTimeCount + approvedLateCount;

  return {
    summary: {
      notStartedCount,
      inProgressOnlyCount,
      awaitingReviewCount,
      approvedOnTimeCount,
      approvedLateCount,
      overdueUnsubmittedCount,
      dueSoonCount,
      urgentActionCount: overdueUnsubmittedCount + dueSoonCount,
      onTimeRateAmongScored: scoredCount
        ? roundTwoDecimals((approvedOnTimeCount / scoredCount) * 100)
        : null,
      activeAssigneeCount: byMember.size,
      averageProcessingHours: averageNumbers(processingDurations),
      averageReviewWaitHours: averageNumbers(reviewWaitDurations),
    },
    urgentTasks,
    memberBreakdown,
  };
}

export function calculatePersonalInsights(
  source: AnalysisTask[],
  subjectUserId: string,
  referenceMs = Date.now(),
): PersonalReportInsights {
  const activeTasks = source.filter((t) => !t.cancelled && t.assigneeId === subjectUserId);
  const taskAssessments = activeTasks.map((t) => evaluateTaskAssessment(t, referenceMs));

  let onTimeCount = 0;
  let lateUpTo24hCount = 0;
  let late24To48hCount = 0;
  let late48To72hCount = 0;
  let lateOver72hCount = 0;
  let awaitingReviewCount = 0;
  let inProgressOnlyCount = 0;
  let notStartedCount = 0;
  let overdueUnsubmittedCount = 0;
  const processingDurations: number[] = [];
  const reviewWaitDurations: number[] = [];

  for (const ev of taskAssessments) {
    if (ev.processingHours !== null) processingDurations.push(ev.processingHours);
    if (ev.reviewWaitHours !== null) reviewWaitDurations.push(ev.reviewWaitHours);

    if (ev.status === 'BACKLOG' || ev.status === 'TODO') notStartedCount += 1;
    else if (ev.status === 'IN_PROGRESS') inProgressOnlyCount += 1;
    else if (ev.status === 'IN_REVIEW') awaitingReviewCount += 1;

    switch (ev.timelinessLabel) {
      case 'ON_TIME':
        onTimeCount += 1;
        break;
      case 'LATE_0_24H':
        lateUpTo24hCount += 1;
        break;
      case 'LATE_24_48H':
        late24To48hCount += 1;
        break;
      case 'LATE_48_72H':
        late48To72hCount += 1;
        break;
      case 'LATE_OVER_72H':
        lateOver72hCount += 1;
        break;
      case 'OVERDUE_UNSUBMITTED':
        overdueUnsubmittedCount += 1;
        break;
      default:
        break;
    }
  }

  const scoredCount =
    onTimeCount + lateUpTo24hCount + late24To48hCount + late48To72hCount + lateOver72hCount;

  return {
    subjectUserId,
    punctuality: {
      onTimeCount,
      lateUpTo24hCount,
      late24To48hCount,
      late48To72hCount,
      lateOver72hCount,
      onTimeRate: scoredCount ? roundTwoDecimals((onTimeCount / scoredCount) * 100) : null,
    },
    openTasksCount: awaitingReviewCount + inProgressOnlyCount + notStartedCount,
    awaitingReviewCount,
    inProgressOnlyCount,
    notStartedCount,
    overdueUnsubmittedCount,
    averageProcessingHours: averageNumbers(processingDurations),
    averageReviewWaitHours: averageNumbers(reviewWaitDurations),
    taskAssessments,
  };
}
