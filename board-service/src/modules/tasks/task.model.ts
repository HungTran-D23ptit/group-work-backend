import { Document, ObjectId } from 'mongodb';
import { idToString } from '../../common/utils/id-filter';

export enum TaskPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
  NONE = 'NONE',
}

export interface ChecklistItem {
  id: string;
  title: string;
  completed: boolean;
  createdBy: string;
  createdAt: Date;
  updatedBy: string;
  updatedAt: Date;
}

export interface TaskRecord extends Document {
  _id: string | ObjectId;
  projectId: string | ObjectId;
  code?: string | null;
  title?: string;
  description?: string;
  priority?: TaskPriority;
  status?: string | null;
  columnId?: string | null;
  position?: number | null;
  assigneeId?: string | ObjectId | null;
  assigneeIds?: (string | ObjectId)[];
  checklistItems?: ChecklistItem[];
  labelIds?: string[];
  dependsOnTaskIds?: (string | ObjectId)[];
  requirementId?: string | ObjectId | null;
  requirementIds?: (string | ObjectId)[];
  version?: number | null;
  startDate?: Date | null;
  dueDate?: Date | null;
  completedAt?: Date | null;
  approvedAt?: Date | null;
  approvedBy?: string | null;
  completedByUserId?: string | null;
  createdBy?: string | ObjectId | null;
  createdAt?: Date;
  updatedAt?: Date;
  assignedAt?: Date | null;
  deletedAt?: Date | null;
  deletedBy?: string | null;
}

export type TaskAction =
  | 'CREATED'
  | 'UPDATED'
  | 'ASSIGNED'
  | 'REASSIGNED'
  | 'DELETED'
  | 'REOPENED'
  | 'KANBAN_MOVED'
  | 'RESULT_SUBMITTED'
  | 'RESULT_APPROVED'
  | 'RESULT_CHANGES_REQUESTED'
  | 'EVIDENCE_ATTACHED'
  | 'EVIDENCE_REPLACED'
  | 'REQUIREMENT_LINKED'
  | 'CHECKLIST_ITEM_ADDED'
  | 'CHECKLIST_ITEM_UPDATED'
  | 'CHECKLIST_ITEM_TOGGLED'
  | 'CHECKLIST_ITEM_DELETED'
  | 'LABELS_UPDATED'
  | 'LABEL_REMOVED';

export type TaskChanges = Record<string, { before: unknown; after: unknown }>;

export interface TaskHistoryRecord {
  projectId: string;
  taskId: string;
  version: number;
  action: TaskAction;
  actorId: string;
  occurredAt: Date;
  changes: TaskChanges;
  reason: string | null;
}

export function taskStatus(status?: string | null): string {
  return status?.toUpperCase() || 'TODO';
}

export const TASK_STATUS_GROUPS = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'] as const;
export type TaskStatusGroup = (typeof TASK_STATUS_GROUPS)[number];

export const LEGACY_TASK_STATUSES: Record<TaskStatusGroup, string[]> = {
  TODO: ['', 'BACKLOG'],
  IN_PROGRESS: [],
  REVIEW: ['IN_REVIEW'],
  DONE: ['COMPLETED'],
};

export function taskViewStatus(value?: string | null): string {
  const status = taskStatus(value);
  return TASK_STATUS_GROUPS.find((group) =>
    LEGACY_TASK_STATUSES[group].includes(status),
  ) ?? status;
}

export function taskStatusFilter(group: TaskStatusGroup, includeLegacyAliases = true) {
  const aliases = includeLegacyAliases
    ? LEGACY_TASK_STATUSES[group]
    : LEGACY_TASK_STATUSES[group].filter((status) => status !== 'IN_REVIEW' && status !== 'BACKLOG');
  return [
    ...[group, ...aliases].map((status) => new RegExp(`^${status}$`, 'i')),
    ...(group === 'TODO' ? [null] : []),
  ];
}

export function isDoneStatus(status?: string | null): boolean {
  return taskStatus(status) === 'DONE' || taskStatus(status) === 'COMPLETED';
}

export function taskAssignees(task: TaskRecord): string[] {
  return [
    ...new Set(
      [
        task.assigneeId,
        ...(Array.isArray(task.assigneeIds) ? task.assigneeIds : []),
      ]
        .filter(Boolean)
        .map(idToString),
    ),
  ];
}

export function taskDependencies(task: TaskRecord): string[] {
  return [
    ...new Set(
      (Array.isArray(task.dependsOnTaskIds) ? task.dependsOnTaskIds : []).map(
        idToString,
      ),
    ),
  ];
}

export function taskVersion(task: TaskRecord): number {
  return task.version ?? 1;
}
