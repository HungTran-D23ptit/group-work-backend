import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { WorkspaceClient } from '../../../common/clients/workspace.client';
import { idToString } from '../../../common/utils/id-filter';
import { EvidenceRecordService } from '../../requirements-evidence/services/evidence-record.service';
import { KanbanStore } from '../../kanban/kanban.store';
import { taskStatus } from '../../tasks/task.model';
import { toKanbanCard } from '../../tasks/task-row';
import { TaskStore } from '../../tasks/task-store.service';
import { TaskUnblockNotifier } from '../../work-shared/task-unblock.notifier';
import { TaskResultReviewDto } from '../dtos/task-result-review.dto';
import {
  TaskResultDecision,
  TaskResultEntity,
  TaskResultStatus,
} from '../schemas/task-result.schema';
import {
  TaskResultRecordService,
  TaskResultResponse,
} from './task-result-record.service';
import {
  assertApprovalAllowed,
  assertReviewAllowed,
} from './task-result.rules';

export const TASK_STATUS_DONE = 'DONE';
export const TASK_STATUS_CHANGES_REQUESTED = 'IN_PROGRESS';

@Injectable()
export class TaskResultReviewService {
  constructor(
    @InjectModel(TaskResultEntity.name)
    private readonly resultModel: Model<TaskResultEntity>,
    private readonly recordService: TaskResultRecordService,
    private readonly store: TaskStore,
    private readonly evidenceRecords: EvidenceRecordService,
    private readonly kanban: KanbanStore,
    @Optional() private readonly unblockNotifier?: TaskUnblockNotifier,
    @Optional() private readonly workspaceClient?: WorkspaceClient,
  ) {}

  async review(
    projectId: string,
    taskId: string,
    resultId: string,
    dto: TaskResultReviewDto,
    access: ProjectAccessContext,
  ): Promise<TaskResultResponse> {
    const reason = dto.reason?.trim() || null;
    const approved = dto.decision === TaskResultDecision.APPROVED;
    const policy = this.workspaceClient
      ? await this.workspaceClient.getEvidencePolicy(
          projectId,
          access.authorization,
        )
      : null;
    const allowSelfApproval = Boolean(policy?.allowSelfApproval);
    const response = await this.store.transaction(projectId, async (session) => {
      const task = await this.store.get(projectId, taskId, session);
      if (dto.placement) this.store.assertVersion(task, dto.placement.version);
      const project = idToString(task.projectId);
      const result = await this.recordService.getResult(
        project,
        idToString(task._id),
        resultId,
        session,
      );
      assertReviewAllowed({
        status: result.status,
        submittedBy: result.submittedBy,
        access,
        decision: dto.decision,
        reason,
        allowSelfApproval,
      });
      if (!['REVIEW', 'IN_REVIEW'].includes(taskStatus(task.status))) {
        throw new ConflictException('This task is no longer in review');
      }
      const blockedByTaskIds = approved || dto.placement
        ? await this.store.blockedBy(projectId, task, session)
        : [];
      if (approved) {
        const evidenceIds = result.evidence.map(
          (snapshot) => snapshot.evidenceId,
        );
        const evidence = await this.evidenceRecords.findByIds(
          project,
          evidenceIds,
          session,
        );
        const statuses = new Map(
          evidence.map((item) => [item.id, item.status]),
        );
        assertApprovalAllowed({
          policyMode: result.evidencePolicy,
          blockedByTaskIds,
          evidenceStatuses: evidenceIds.map(
            (id) => statuses.get(id) ?? 'MISSING',
          ),
        });
      } else if (blockedByTaskIds.length) {
        throw new ConflictException({
          code: 'TASK_DEPENDENCIES_UNMET',
          message: 'Complete the prerequisite tasks before moving this card',
          blockedByTaskIds,
        });
      }

      const taskStatusAfterReview = approved ? TASK_STATUS_DONE : TASK_STATUS_CHANGES_REQUESTED;
      const placement = await this.kanban.forStatus(projectId, taskStatusAfterReview, session, task, dto.placement);
      const reviewedAt = new Date();
      const status = approved
        ? TaskResultStatus.APPROVED
        : TaskResultStatus.CHANGES_REQUESTED;
      const reviewed = await this.resultModel
        .findOneAndUpdate(
          { _id: result._id, status: TaskResultStatus.PENDING },
          {
            $set: {
              status,
              review: {
                decision: dto.decision,
                reason,
                reviewedBy: access.userId,
                reviewedAt,
              },
            },
          },
          { new: true, session },
        )
        .exec();
      if (!reviewed)
        throw new ConflictException('This result has already been reviewed');

      const updatedTask = await this.store.change(
        projectId,
        task,
        {
          action: approved ? 'RESULT_APPROVED' : 'RESULT_CHANGES_REQUESTED',
          actorId: access.userId,
          occurredAt: reviewedAt,
          reason,
          fields: approved
            ? {
                status: taskStatusAfterReview,
                ...placement,
                completedAt: reviewedAt,
                approvedAt: reviewedAt,
                approvedBy: access.userId,
                completedByUserId: result.submittedBy,
              }
            : { status: taskStatusAfterReview, ...placement },
          references: {
            resultId: { before: null, after: reviewed.id },
            resultStatus: { before: TaskResultStatus.PENDING, after: status },
          },
        },
        session,
      );
      return { ...this.recordService.toResponse(reviewed), task: toKanbanCard(updatedTask) };
    });
    if (approved) {
      // Mục 42: sau khi duyệt xong (ngoài transaction), báo người phụ trách các task vừa được gỡ chặn.
      // Lỗi gửi thông báo không làm hỏng thao tác duyệt.
      await this.unblockNotifier?.notifyUnblocked(projectId, taskId, access);
    }
    return response;
  }
}
