import { PipelineStage, Types } from 'mongoose';

type WorkId = string | Types.ObjectId;

export interface WorkTask {
  _id: WorkId;
  status?: string;
  title?: string;
  dueDate?: Date | null;
  completedAt?: Date | null;
  assigneeId?: WorkId | null;
  assigneeIds?: WorkId[];
  completedByUserId?: WorkId | null;
  completedResult?: { submittedBy?: WorkId };
}

export function workIds(id: string): WorkId[] {
  return Types.ObjectId.isValid(id) ? [id, new Types.ObjectId(id)] : [id];
}

export function workAssignees(task: WorkTask): string[] {
  const ids = [
    task.assigneeId,
    ...(Array.isArray(task.assigneeIds) ? task.assigneeIds : []),
  ];
  return [...new Set(ids.filter(Boolean).map(String))];
}

export function completionUser(task: WorkTask): string | null {
  const id = task.completedByUserId || task.completedResult?.submittedBy;
  return id ? String(id) : null;
}

export function approvedTaskResultLookup(): PipelineStage[] {
  return [
    {
      $lookup: {
        from: 'task_results',
        let: {
          taskId: { $toString: '$_id' },
          project: { $toString: '$projectId' },
          eligible: {
            $in: [{ $toUpper: { $ifNull: ['$status', ''] } }, ['DONE', 'COMPLETED']],
          },
          approval: { $ifNull: ['$approvedAt', '$completedAt', null] },
        },
        pipeline: [
          {
            $match: {
              status: 'APPROVED',
              $expr: {
                $and: [
                  '$$eligible',
                  { $eq: ['$taskId', '$$taskId'] },
                  { $eq: [{ $toString: '$projectId' }, '$$project'] },
                  {
                    $or: [
                      { $eq: ['$$approval', null] },
                      { $eq: ['$review.reviewedAt', '$$approval'] },
                    ],
                  },
                ],
              },
            },
          },
          { $sort: { attempt: -1, _id: -1 } },
          { $limit: 1 },
          { $project: { _id: 0, submittedBy: 1 } },
        ],
        as: 'completedResult',
      },
    },
    { $set: { completedResult: { $first: '$completedResult' } } },
  ];
}
