import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { LogActivity } from '../../../common/decorators/log-activity.decorator';
import { ProjectAccess } from '../../../common/decorators/project-access.decorator';
import { ProjectPermissions } from '../../../common/decorators/project-permissions.decorator';
import { ProjectRoles } from '../../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../../common/guards/project-membership.guard';
import { WORK_ROLES, TASK_UPDATE_PERMISSION } from '../../work-shared/work-policy';
import { CreateExtensionRequestDto, DecideExtensionDto, ExtensionQueryDto } from '../dtos/extension-request.dto';
import { ExtensionStatus } from '../schemas/extension-request.schema';
import { ExtensionRequestResponse, TaskExtensionService } from '../services/task-extension.service';

@ApiTags('Work - Task Extensions')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId')
export class TaskExtensionController {
  constructor(private readonly service: TaskExtensionService) {}

  @Post('tasks/:taskId/extension-requests')
  @ProjectRoles(...WORK_ROLES.contributors)
  @ProjectPermissions(TASK_UPDATE_PERMISSION)
  @ResponseMessage('Gửi yêu cầu gia hạn công việc thành công')
  @LogActivity<ExtensionRequestResponse>({
    action: 'TASK_EXTENSION_REQUESTED',
    entityType: 'TASK',
    entityId: ({ response }) => response.taskId,
    summary: ({ response }) => `Requested a due date extension to ${response.requestedDueDate}`,
    metadata: ({ response }) => ({ extensionRequestId: response.id, requestedDueDate: response.requestedDueDate }),
  })
  @ApiOperation({ summary: 'Request a due date extension (task assignee)' })
  @ApiResponse({ status: 400, description: 'Requested date not in the future / not after current due date' })
  @ApiResponse({ status: 409, description: 'Task done, or a request is already pending' })
  create(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: CreateExtensionRequestDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.create(projectId, taskId, dto, access);
  }

  @Get('tasks/:taskId/extension-requests')
  @ResponseMessage('Lấy lịch sử yêu cầu gia hạn của công việc thành công')
  @ApiOperation({ summary: 'Extension request history of a task' })
  listForTask(@Param('projectId') projectId: string, @Param('taskId') taskId: string, @Query() query: ExtensionQueryDto) {
    return this.service.listForTask(projectId, taskId, query);
  }

  @Get('extension-requests')
  @ResponseMessage('Lấy danh sách yêu cầu gia hạn trong dự án thành công')
  @ApiOperation({ summary: 'Extension requests in the project (filter PENDING for the Owner inbox)' })
  listForProject(@Param('projectId') projectId: string, @Query() query: ExtensionQueryDto) {
    return this.service.listForProject(projectId, query);
  }

  @Post('tasks/:taskId/extension-requests/:requestId/decision')
  @HttpCode(HttpStatus.OK)
  @ProjectRoles(...WORK_ROLES.managers)
  @ProjectPermissions('result.review')
  @ResponseMessage('Xử lý yêu cầu gia hạn công việc thành công')
  @LogActivity<ExtensionRequestResponse>({
    action: 'TASK_EXTENSION_DECIDED',
    entityType: 'TASK',
    entityId: ({ response }) => response.taskId,
    summary: ({ response }) =>
      response.status === ExtensionStatus.APPROVED
        ? `Approved due date extension to ${response.requestedDueDate}`
        : 'Rejected a due date extension',
    metadata: ({ response }) => ({ extensionRequestId: response.id, status: response.status }),
    notify: ({ response }) => ({
      recipientIds: [response.requestedBy],
      type: 'TASK_EXTENSION_DECIDED',
      title:
        response.status === ExtensionStatus.APPROVED
          ? 'Your extension request was approved'
          : 'Your extension request was rejected',
      target: { type: 'TASK', id: response.taskId, taskId: response.taskId },
    }),
  })
  @ApiOperation({ summary: 'Approve (updates task due date + history) or reject an extension (Owner)' })
  @ApiResponse({ status: 403, description: 'Not Owner, or deciding own request' })
  @ApiResponse({ status: 409, description: 'Already decided, or task due date changed since the request' })
  decide(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('requestId') requestId: string,
    @Body() dto: DecideExtensionDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.decide(projectId, taskId, requestId, dto, access);
  }

  @Post('tasks/:taskId/extension-requests/:requestId/cancel')
  @HttpCode(HttpStatus.OK)
  @ProjectRoles(...WORK_ROLES.contributors)
  @ResponseMessage('Hủy yêu cầu gia hạn công việc thành công')
  @ApiOperation({ summary: 'Cancel my pending extension request' })
  cancel(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('requestId') requestId: string,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.cancel(projectId, taskId, requestId, access);
  }
}
