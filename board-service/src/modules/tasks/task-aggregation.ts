import { Document, Filter } from 'mongodb';
import { projectIdFilter } from '../../common/utils/id-filter';
import { LEGACY_TASK_STATUSES, TASK_STATUS_GROUPS, TaskPriority, TaskRecord } from './task.model';

export const STATUS_BUCKETS = { TODO: 'todo', IN_PROGRESS: 'inProgress', REVIEW: 'review', DONE: 'done' } as const;
export const HAS_DUE_DATE = { $eq: [{ $type: '$dueDate' }, 'date'] };

export const NORMALIZED_STATUS = {
  $let: {
    vars: { status: {
      $cond: [{ $eq: [{ $type: '$status' }, 'string'] }, { $toUpper: '$status' }, ''],
    } },
    in: {
      $switch: {
        branches: TASK_STATUS_GROUPS.filter((status) => LEGACY_TASK_STATUSES[status].length)
          .map((status) => ({
            case: { $in: ['$$status', LEGACY_TASK_STATUSES[status]] },
            then: status,
          })),
        default: '$$status',
      },
    },
  },
};

const PERSONAL_STATUS = {
  $let: {
    vars: { status: NORMALIZED_STATUS },
    in: { $cond: [{ $in: ['$$status', TASK_STATUS_GROUPS] }, '$$status', 'TODO'] },
  },
};

export function assigneeScope(ids: string[]): Filter<TaskRecord> {
  const values = [...new Set(ids)].flatMap((id) => projectIdFilter(id).$in);
  return { $or: [{ assigneeId: { $in: values } }, { assigneeIds: { $in: values } }] };
}

export function personalTaskStages(scope: Filter<TaskRecord>, now: Date): Document[] {
  return [
    { $match: scope },
    { $set: {
      status: PERSONAL_STATUS,
      priority: { $ifNull: ['$priority', TaskPriority.MEDIUM] },
      dueDate: { $cond: [HAS_DUE_DATE, '$dueDate', null] },
    } },
    { $set: {
      isOverdue: { $and: [
        { $ne: ['$status', 'DONE'] },
        { $ne: ['$dueDate', null] },
        { $lt: ['$dueDate', now] },
      ] },
    } },
  ];
}
