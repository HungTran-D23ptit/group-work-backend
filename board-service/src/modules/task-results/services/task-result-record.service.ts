import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import type { toKanbanCard } from '../../tasks/task-row';
import {
  TaskResultDocument,
  TaskResultEntity,
  TaskResultStatus,
} from '../schemas/task-result.schema';

export type TaskResultResponse = TaskResultEntity & {
  id: string;
  task?: ReturnType<typeof toKanbanCard>;
};

@Injectable()
export class TaskResultRecordService {
  constructor(
    @InjectModel(TaskResultEntity.name)
    private readonly resultModel: Model<TaskResultEntity>,
  ) {}

  async getResult(
    projectId: string,
    taskId: string,
    resultId: string,
    session?: ClientSession,
  ): Promise<TaskResultDocument> {
    const result = await this.resultModel
      .findOne({ _id: resultId, projectId, taskId }, null, { session })
      .exec();
    if (!result) {
      throw new NotFoundException('Task result was not found for this task');
    }
    return result;
  }

  async hasPending(projectId: string, taskId: string, session: ClientSession): Promise<boolean> {
    const pending = await this.resultModel
      .exists({ projectId, taskId, status: TaskResultStatus.PENDING })
      .session(session)
      .exec();
    return pending !== null;
  }

  async nextAttempt(projectId: string, taskId: string, session: ClientSession): Promise<number> {
    const latest = await this.resultModel
      .findOne({ projectId, taskId }, null, { session })
      .sort({ attempt: -1 })
      .select({ attempt: 1 })
      .lean()
      .exec();
    return (latest?.attempt ?? 0) + 1;
  }

  toResponse(result: TaskResultDocument): TaskResultResponse {
    return {
      id: result.id,
      projectId: result.projectId,
      taskId: result.taskId,
      attempt: result.attempt,
      summary: result.summary,
      links: [...result.links],
      evidence: result.evidence.map((snapshot) => ({
        evidenceId: snapshot.evidenceId,
        title: snapshot.title,
        type: snapshot.type,
        status: snapshot.status,
        version: snapshot.version,
        documentId: snapshot.documentId,
      })),
      evidencePolicy: result.evidencePolicy,
      submittedBy: result.submittedBy,
      assigneeIdAtSubmission: result.assigneeIdAtSubmission ?? null,
      dueDateAtSubmission: result.dueDateAtSubmission ?? null,
      status: result.status,
      review: result.review
        ? {
            decision: result.review.decision,
            reason: result.review.reason,
            reviewedBy: result.review.reviewedBy,
            reviewedAt: result.review.reviewedAt,
          }
        : null,
      createdAt: result.createdAt,
      updatedAt: result.updatedAt,
    };
  }
}
