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
import { BlockerQueryDto, CreateBlockerDto, ResolveBlockerDto } from '../dtos/task-blocker.dto';
import { TaskBlockerResponse, TaskBlockerService } from '../services/task-blocker.service';

@ApiTags('Work - Task Blockers')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId')
export class TaskBlockerController {
  constructor(private readonly service: TaskBlockerService) {}

  @Post('tasks/:taskId/blockers')
  @ProjectRoles(...WORK_ROLES.contributors)
  @ProjectPermissions(TASK_UPDATE_PERMISSION)
  @ResponseMessage('Báo cáo trở ngại công việc thành công')
  @LogActivity<TaskBlockerResponse>({
    action: 'TASK_BLOCKER_REPORTED',
    entityType: 'TASK',
    entityId: ({ response }) => response.taskId,
    summary: ({ response }) => `Reported blocker: ${response.title}`,
    metadata: ({ response }) => ({ blockerId: response.id }),
  })
  @ApiOperation({ summary: 'Report a manual blocker on a task (Owner or assignee)' })
  @ApiResponse({ status: 403, description: 'Viewer, or Member who is not the assignee' })
  create(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: CreateBlockerDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.create(projectId, taskId, dto, access);
  }

  @Get('tasks/:taskId/blockers')
  @ResponseMessage('Lấy danh sách trở ngại của công việc thành công')
  @ApiOperation({ summary: 'List blockers of a task' })
  listForTask(@Param('projectId') projectId: string, @Param('taskId') taskId: string, @Query() query: BlockerQueryDto) {
    return this.service.listForTask(projectId, taskId, query);
  }

  @Get('blockers')
  @ResponseMessage('Lấy danh sách trở ngại của dự án thành công')
  @ApiOperation({ summary: 'List blockers in the project (filter OPEN to see what is stuck)' })
  listForProject(@Param('projectId') projectId: string, @Query() query: BlockerQueryDto) {
    return this.service.listForProject(projectId, query);
  }

  @Post('tasks/:taskId/blockers/:blockerId/resolve')
  @HttpCode(HttpStatus.OK)
  @ProjectRoles(...WORK_ROLES.contributors)
  @ProjectPermissions(TASK_UPDATE_PERMISSION)
  @ResponseMessage('Giải quyết trở ngại công việc thành công')
  @LogActivity<TaskBlockerResponse>({
    action: 'TASK_BLOCKER_RESOLVED',
    entityType: 'TASK',
    entityId: ({ response }) => response.taskId,
    summary: ({ response }) => `Resolved blocker: ${response.title}`,
    metadata: ({ response }) => ({ blockerId: response.id }),
    notify: ({ response, actorId }) =>
      response.createdBy !== actorId
        ? {
            recipientIds: [response.createdBy],
            type: 'TASK_BLOCKER_RESOLVED',
            title: 'A blocker you reported was resolved',
            target: { type: 'TASK', id: response.taskId, taskId: response.taskId },
          }
        : null,
  })
  @ApiOperation({ summary: 'Resolve a blocker (Owner, reporter or task assignee)' })
  @ApiResponse({ status: 409, description: 'Already resolved' })
  resolve(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('blockerId') blockerId: string,
    @Body() dto: ResolveBlockerDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.resolve(projectId, taskId, blockerId, dto.resolution, access);
  }
}
