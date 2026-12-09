import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { WorkspaceClient } from '../../../common/clients/workspace.client';
import { idToString } from '../../../common/utils/id-filter';
import { EvidenceRecordService } from '../../requirements-evidence/services/evidence-record.service';
import { KanbanStore } from '../../kanban/kanban.store';
import { toKanbanCard } from '../../tasks/task-row';
import { TaskStore } from '../../tasks/task-store.service';
import { TaskResultSubmitDto } from '../dtos/task-result-submit.dto';
import { TaskResultEntity } from '../schemas/task-result.schema';
import { toTaskSnapshot } from './task-reference.service';
import {
  TaskResultRecordService,
  TaskResultResponse,
} from './task-result-record.service';
import { assertSubmissionAllowed } from './task-result.rules';

export const TASK_STATUS_IN_REVIEW = 'REVIEW';

@Injectable()
export class TaskResultSubmissionService {
  constructor(
    @InjectModel(TaskResultEntity.name)
    private readonly resultModel: Model<TaskResultEntity>,
    private readonly recordService: TaskResultRecordService,
    private readonly store: TaskStore,
    private readonly evidenceRecords: EvidenceRecordService,
    private readonly workspaceClient: WorkspaceClient,
    private readonly kanban: KanbanStore,
  ) {}

  async submit(
    projectId: string,
    taskId: string,
    dto: TaskResultSubmitDto,
    access: ProjectAccessContext,
  ): Promise<TaskResultResponse> {
    const policy = await this.workspaceClient.getEvidencePolicy(
      projectId,
      access.authorization,
    );
    const evidenceIds = dto.evidenceIds ?? [];

    try {
      return await this.store.transaction(projectId, async (session) => {
        const taskRecord = await this.store.get(projectId, taskId, session);
        if (dto.placement) this.store.assertVersion(taskRecord, dto.placement.version);
        const task = toTaskSnapshot(taskRecord);
        const project = idToString(taskRecord.projectId);
        const hasPendingSubmission = await this.recordService.hasPending(
          project,
          task.id,
          session,
        );
        const blockedByTaskIds = await this.store.blockedBy(
          projectId,
          taskRecord,
          session,
        );
        const evidence = await this.evidenceRecords.findByIds(
          project,
          evidenceIds,
          session,
        );
        assertSubmissionAllowed({
          task,
          access,
          hasPendingSubmission,
          blockedByTaskIds,
          policyMode: policy.mode,
          requestedEvidenceIds: evidenceIds,
          evidence: evidence.map((item) => ({
            id: item.id,
            taskId: item.taskId,
            status: item.status,
          })),
        });
        const placement = await this.kanban.forStatus(
          projectId, TASK_STATUS_IN_REVIEW, session, taskRecord, dto.placement,
        );

        const [result] = await this.resultModel.create(
          [
            {
              projectId: project,
              taskId: task.id,
              attempt: await this.recordService.nextAttempt(
                project,
                task.id,
                session,
              ),
              summary: dto.summary.trim(),
              links: dto.links ?? [],
              evidence: evidence.map((item) => ({
                evidenceId: item.id,
                title: item.title,
                type: item.type,
                status: item.status,
                version: item.version,
                documentId: item.documentId ?? null,
              })),
              evidencePolicy: policy.mode,
              submittedBy: access.userId,
              assigneeIdAtSubmission: taskRecord.assigneeId
                ? idToString(taskRecord.assigneeId)
                : task.assigneeIds.length === 1
                  ? task.assigneeIds[0]
                  : null,
              dueDateAtSubmission: taskRecord.dueDate ?? null,
            },
          ],
          { session },
        );
        const updatedTask = await this.store.change(
          projectId,
          taskRecord,
          {
            action: 'RESULT_SUBMITTED',
            actorId: access.userId,
            fields: { status: TASK_STATUS_IN_REVIEW, ...placement },
            references: { resultId: { before: null, after: result.id } },
          },
          session,
        );
        return { ...this.recordService.toResponse(result), task: toKanbanCard(updatedTask) };
      });
    } catch (error) {
      if (this.evidenceRecords.isDuplicateKeyError(error)) {
        throw new ConflictException(
          'This task already has a result waiting for review',
        );
      }
      throw error;
    }
  }
}
