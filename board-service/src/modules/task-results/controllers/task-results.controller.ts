import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ProjectAccessContext,
  ProjectRole,
} from '../../../common/access/project-access.types';
import { LogActivity } from '../../../common/decorators/log-activity.decorator';
import { RequireActiveProject } from '../../../common/decorators/active-project.decorator';
import { ProjectAccess } from '../../../common/decorators/project-access.decorator';
import { ProjectPermissions } from '../../../common/decorators/project-permissions.decorator';
import { ProjectRoles } from '../../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../../common/guards/project-membership.guard';
import { TaskResultQueryDto } from '../dtos/task-result-query.dto';
import { TaskResultReviewDto } from '../dtos/task-result-review.dto';
import { TaskResultSubmitDto } from '../dtos/task-result-submit.dto';
import { TaskResultStatus } from '../schemas/task-result.schema';
import { TaskResultHistoryService } from '../services/task-result-history.service';
import { TaskResultResponse } from '../services/task-result-record.service';
import { TaskResultReviewService } from '../services/task-result-review.service';
import { TaskResultSubmissionService } from '../services/task-result-submission.service';

@ApiTags('Work - Task Results')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId/tasks/:taskId/results')
export class TaskResultsController {
  constructor(
    private readonly submissionService: TaskResultSubmissionService,
    private readonly reviewService: TaskResultReviewService,
    private readonly historyService: TaskResultHistoryService,
  ) {}

  @Post()
  @ProjectPermissions('result.submit')
  @ResponseMessage('Nộp kết quả công việc thành công')
  @RequireActiveProject()
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @LogActivity<TaskResultResponse>({
    action: 'TASK_RESULT_SUBMITTED',
    entityType: 'TASK_RESULT',
    entityId: ({ response }) => response.id,
    summary: ({ response }) =>
      `Submitted result attempt #${response.attempt} for review`,
    metadata: ({ response }) => ({
      taskId: response.taskId,
      attempt: response.attempt,
      evidenceCount: response.evidence.length,
    }),
  })
  @ApiOperation({
    summary: 'Submit a task result for Owner review',
    description:
      'Checks the assignee, prerequisite tasks, one pending result per task, and the project evidence policy.',
  })
  @ApiResponse({ status: 201, description: 'Result submitted; task moves to REVIEW' })
  @ApiResponse({ status: 400, description: 'Evidence required by policy or invalid evidence' })
  @ApiResponse({ status: 403, description: 'Viewer, or Member who is not an assignee' })
  @ApiResponse({ status: 409, description: 'Task done, result already pending, or prerequisites unfinished' })
  submit(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: TaskResultSubmitDto,
    @ProjectAccess() access: ProjectAccessContext,
  ): Promise<TaskResultResponse> {
    return this.submissionService.submit(projectId, taskId, dto, access);
  }

  @Get()
  @ResponseMessage('Lấy lịch sử nộp và duyệt kết quả công việc thành công')
  @ApiOperation({
    summary: 'List the submission and review history of a task',
    description: 'Newest attempt first; history entries are immutable.',
  })
  findMany(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Query() query: TaskResultQueryDto,
  ) {
    return this.historyService.findMany(projectId, taskId, query);
  }

  @Get(':resultId')
  @ResponseMessage('Lấy chi tiết bản nộp kết quả công việc thành công')
  @ApiOperation({ summary: 'Get one task result submission' })
  findOne(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('resultId') resultId: string,
  ): Promise<TaskResultResponse> {
    return this.historyService.findOne(projectId, taskId, resultId);
  }

  @Post(':resultId/reviews')
  @ProjectPermissions('result.review')
  @ResponseMessage('Duyệt kết quả công việc thành công')
  @RequireActiveProject()
  @ProjectRoles(ProjectRole.OWNER)
  @HttpCode(HttpStatus.OK)
  @LogActivity<TaskResultResponse>({
    action: 'TASK_RESULT_REVIEWED',
    entityType: 'TASK_RESULT',
    entityId: ({ response }) => response.id,
    summary: ({ response }) =>
      response.status === TaskResultStatus.APPROVED
        ? `Approved result attempt #${response.attempt}; task is done`
        : `Requested changes on result attempt #${response.attempt}`,
    metadata: ({ response }) => ({
      taskId: response.taskId,
      attempt: response.attempt,
      decision: response.review?.decision ?? null,
    }),
    notify: ({ response, actorId }) =>
      response.submittedBy !== actorId
        ? {
            recipientIds: [response.submittedBy],
            type: 'TASK_RESULT_REVIEWED',
            title:
              response.status === TaskResultStatus.APPROVED
                ? 'Your task result was approved'
                : 'Changes were requested on your task result',
            target: { type: 'TASK_RESULT', id: response.id, taskId: response.taskId },
          }
        : null,
  })
  @ApiOperation({
    summary: 'Approve a task result as Done or request changes',
    description:
      'Requires Owner role or result.review permission; self-review is allowed only when allowSelfApproval is enabled. Requesting changes requires a reason.',
  })
  @ApiResponse({ status: 403, description: 'Missing review permission, or self-review is disabled by project policy' })
  @ApiResponse({ status: 409, description: 'Already reviewed, or approval preconditions not met' })
  review(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('resultId') resultId: string,
    @Body() dto: TaskResultReviewDto,
    @ProjectAccess() access: ProjectAccessContext,
  ): Promise<TaskResultResponse> {
    return this.reviewService.review(projectId, taskId, resultId, dto, access);
  }
}
