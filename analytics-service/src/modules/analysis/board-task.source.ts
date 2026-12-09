import type { AnalysisTask, TaskPriority, TaskStatus, TaskTrace } from './analysis.calculator';
import { TASK_PRIORITIES } from './analysis.calculator';

export const SOURCE_EXCLUSION_REASONS = [
  'MULTIPLE_ASSIGNEES',
  'UNASSIGNED',
  'MISSING_DUE_DATE',
  'UNSUPPORTED_STATUS',
  'INVALID_RECORD',
] as const;
export type SourceExclusionReason = (typeof SOURCE_EXCLUSION_REASONS)[number];

export interface SourceExcludedTask {
  taskId: string;
  reason: SourceExclusionReason;
}

export interface SourceDataQuality {
  sourceExcludedCount: number;
  sourceExcludedTasks: SourceExcludedTask[];
  dueHistoryUnavailable: boolean;
  traceUnavailable?: boolean;
}

export interface TaskSourceResult {
  tasks: AnalysisTask[];
  sourceQuality?: SourceDataQuality;
}

export interface WorkTaskRecord {
  _id?: unknown;
  title?: unknown;
  status?: unknown;
  priority?: unknown;
  dueDate?: unknown;
  dueDateHistory?: unknown;
  createdAt?: unknown;
  assigneeId?: unknown;
  assigneeIds?: unknown;
  cancelled?: unknown;
  description?: unknown;
  checklistItems?: unknown;
  linkedRequirements?: unknown;
}

function readNote(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 1000) : undefined;
}

function readChecklist(value: unknown): { title: string; done: boolean }[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .filter((item): item is { title: string; completed?: unknown } =>
      Boolean(item) && typeof (item as { title?: unknown }).title === 'string' && Boolean((item as { title: string }).title.trim()),
    )
    .slice(0, 50)
    .map((item) => ({ title: item.title.trim().slice(0, 300), done: item.completed === true }));
  return items.length ? items : undefined;
}

function readRequirements(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const labels = value
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const { code, title } = item as { code?: unknown; title?: unknown };
      const name = typeof title === 'string' ? title.trim() : '';
      const prefix = typeof code === 'string' && code.trim() ? `${code.trim()} · ` : '';
      return name ? `${prefix}${name}`.slice(0, 300) : '';
    })
    .filter(Boolean)
    .slice(0, 30);
  return labels.length ? labels : undefined;
}

export interface WorkTaskResultRecord {
  taskId?: unknown;
  attempt?: unknown;
  status?: unknown;
  createdAt?: unknown;
  review?: { reviewedAt?: unknown } | null;
}

export interface WorkEvidenceRecord {
  taskId?: unknown;
  status?: unknown;
}

const ACTIVE_EVIDENCE_STATUSES = new Set(['SUBMITTED', 'NEEDS_SUPPLEMENT', 'APPROVED']);

export function buildTaskTraces(evidences: readonly WorkEvidenceRecord[]): Map<string, TaskTrace> {
  const traces = new Map<string, TaskTrace>();
  const get = (taskId: string): TaskTrace => {
    let trace = traces.get(taskId);
    if (!trace) {
      trace = { evidenceCount: 0, approvedEvidenceCount: 0 };
      traces.set(taskId, trace);
    }
    return trace;
  };
  for (const evidence of evidences) {
    const taskId = idToString(evidence?.taskId);
    const status = typeof evidence?.status === 'string' ? evidence.status : '';
    if (!taskId || !ACTIVE_EVIDENCE_STATUSES.has(status)) continue;
    const trace = get(taskId);
    trace.evidenceCount += 1;
    if (status === 'APPROVED') trace.approvedEvidenceCount += 1;
  }
  return traces;
}

const STATUS_MAP: Record<string, TaskStatus> = {
  BACKLOG: 'BACKLOG',
  TODO: 'TODO',
  TO_DO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  REVIEW: 'IN_REVIEW',
  IN_REVIEW: 'IN_REVIEW',
  DONE: 'DONE',
  COMPLETED: 'DONE',
};

const MAX_TITLE_LENGTH = 300;

export function idToString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof (value as { toHexString?: unknown }).toHexString === 'function') {
    return (value as { toHexString(): string }).toHexString();
  }
  if (value !== null && value !== undefined && typeof (value as object).toString === 'function') {
    const text = String(value);
    return text === '[object Object]' ? '' : text.trim();
  }
  return '';
}

function toIso(value: unknown): string | undefined {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
  }
  return undefined;
}

function normalizeStatus(value: unknown): TaskStatus | null {
  if (value === undefined || value === null || value === '') return 'TODO';
  if (typeof value !== 'string') return null;
  return STATUS_MAP[value.trim().toUpperCase().replace(/[\s-]+/g, '_')] ?? null;
}

function normalizePriority(value: unknown): TaskPriority | undefined {
  if (typeof value !== 'string') return undefined;
  const upper = value.trim().toUpperCase();
  return (TASK_PRIORITIES as readonly string[]).includes(upper) ? (upper as TaskPriority) : undefined;
}

function collectAssignees(task: WorkTaskRecord): string[] {
  const ids = new Set<string>();
  if (typeof task.assigneeId === 'string' && task.assigneeId.trim()) ids.add(task.assigneeId.trim());
  if (Array.isArray(task.assigneeIds)) {
    for (const value of task.assigneeIds) {
      const id = idToString(value);
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

function latestResult(
  results: WorkTaskResultRecord[] | undefined,
  status: 'PENDING' | 'APPROVED',
): WorkTaskResultRecord | undefined {
  let best: WorkTaskResultRecord | undefined;
  for (const result of results ?? []) {
    if (result.status !== status || !toIso(result.createdAt)) continue;
    const attempt = typeof result.attempt === 'number' ? result.attempt : -1;
    const bestAttempt = best && typeof best.attempt === 'number' ? best.attempt : -1;
    if (!best || attempt > bestAttempt) best = result;
  }
  return best;
}

interface DueChange {
  previousDueDate: string | null;
  newDueDate: string;
  changedAtMs: number;
}

function parseDueHistory(value: unknown): DueChange[] {
  if (!Array.isArray(value)) return [];
  const changes: DueChange[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const newDueDate = toIso(record.newDueDate);
    const changedAt = toIso(record.changedAt);
    if (!newDueDate || !changedAt) continue;
    changes.push({ previousDueDate: toIso(record.previousDueDate) ?? null, newDueDate, changedAtMs: Date.parse(changedAt) });
  }
  return changes.sort((a, b) => a.changedAtMs - b.changedAtMs);
}

export function effectiveDueAt(currentDueAt: string, history: DueChange[], atIso: string): string {
  if (!history.length) return currentDueAt;
  const atMs = Date.parse(atIso);
  let due = history[0].previousDueDate ?? currentDueAt;
  for (const change of history) {
    if (change.changedAtMs > atMs) break;
    due = change.newDueDate;
  }
  return due;
}

export function mapWorkTasks(
  rawTasks: readonly WorkTaskRecord[],
  rawResults: readonly WorkTaskResultRecord[],
  traces?: ReadonlyMap<string, TaskTrace> | null,
): TaskSourceResult {
  const resultsByTask = new Map<string, WorkTaskResultRecord[]>();
  for (const result of rawResults) {
    const taskId = idToString(result?.taskId);
    if (!taskId) continue;
    const list = resultsByTask.get(taskId) ?? [];
    list.push(result);
    resultsByTask.set(taskId, list);
  }

  const tasks: AnalysisTask[] = [];
  const excluded: SourceExcludedTask[] = [];
  const seen = new Set<string>();

  for (const record of rawTasks) {
    const id = idToString(record?._id);
    if (!id || id.length > 120 || seen.has(id)) {
      if (id) excluded.push({ taskId: id.slice(0, 120), reason: 'INVALID_RECORD' });
      continue;
    }
    seen.add(id);

    const status = normalizeStatus(record.status);
    if (!status) {
      excluded.push({ taskId: id, reason: 'UNSUPPORTED_STATUS' });
      continue;
    }
    const assignees = collectAssignees(record);
    if (assignees.length > 1) {
      excluded.push({ taskId: id, reason: 'MULTIPLE_ASSIGNEES' });
      continue;
    }
    if (assignees.length === 0 || assignees[0].length > 120) {
      excluded.push({ taskId: id, reason: 'UNASSIGNED' });
      continue;
    }
    const dueAt = toIso(record.dueDate);
    if (!dueAt) {
      excluded.push({ taskId: id, reason: 'MISSING_DUE_DATE' });
      continue;
    }

    const title =
      typeof record.title === 'string' && record.title.trim()
        ? record.title.trim().slice(0, MAX_TITLE_LENGTH)
        : undefined;
    const priority = normalizePriority(record.priority);
    const createdAt = toIso(record.createdAt);
    const results = resultsByTask.get(id);
    const dueHistory = parseDueHistory(record.dueDateHistory);

    const note = readNote(record.description);
    const checklist = readChecklist(record.checklistItems);
    const requirements = readRequirements(record.linkedRequirements);

    const task: AnalysisTask = {
      id,
      ...(title ? { title } : {}),
      ...(priority ? { priority } : {}),
      ...(requirements ? { requirements } : {}),
      ...(note ? { note } : {}),
      ...(checklist ? { checklist } : {}),
      assigneeId: assignees[0],
      status,
      dueAt,
      ...(createdAt ? { createdAt } : {}),
      ...(record.cancelled === true ? { cancelled: true } : {}),
    };
    if (traces) {
      const trace = traces.get(id);
      task.trace = trace
        ? { ...trace }
        : { evidenceCount: 0, approvedEvidenceCount: 0 };
    }

    if (status === 'IN_REVIEW') {
      const pending = latestResult(results, 'PENDING');
      const submittedAt = pending ? toIso(pending.createdAt) : undefined;
      if (submittedAt) task.currentSubmission = { submittedAt, dueAt: effectiveDueAt(dueAt, dueHistory, submittedAt) };
    } else if (status === 'DONE') {
      const approved = latestResult(results, 'APPROVED');
      const submittedAt = approved ? toIso(approved.createdAt) : undefined;
      if (submittedAt) {
        const approvedAt = toIso(approved?.review?.reviewedAt);
        task.approvedSubmission = {
          submittedAt,
          dueAt: effectiveDueAt(dueAt, dueHistory, submittedAt),
          ...(approvedAt ? { approvedAt } : {}),
        };
      }
    }

    tasks.push(task);
  }

  return {
    tasks,
    sourceQuality: {
      sourceExcludedCount: excluded.length,
      sourceExcludedTasks: excluded,
      dueHistoryUnavailable: false,
      ...(traces === null ? { traceUnavailable: true } : {}),
    },
  };
}
