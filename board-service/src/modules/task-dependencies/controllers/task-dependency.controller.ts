import { Body, Controller, Delete, Get, Param, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { LogActivity } from '../../../common/decorators/log-activity.decorator';
import { ProjectAccess } from '../../../common/decorators/project-access.decorator';
import { ProjectPermissions } from '../../../common/decorators/project-permissions.decorator';
import { ProjectRoles } from '../../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../../common/guards/project-membership.guard';
import { WORK_ROLES, TASK_UPDATE_PERMISSION } from '../../work-shared/work-policy';
import { SetDependenciesDto } from '../dtos/set-dependencies.dto';
import { TaskDependencyService, TaskDependencyView } from '../services/task-dependency.service';

const logDependencies = LogActivity<TaskDependencyView>({
  action: 'TASK_DEPENDENCIES_UPDATED',
  entityType: 'TASK',
  entityId: ({ response }) => response.taskId,
  summary: ({ response }) => `Updated prerequisites (${response.prerequisites.length})`,
  metadata: ({ response }) => ({
    prerequisiteTaskIds: response.prerequisites.map((p) => p.taskId).join(','),
    blocked: response.blocked,
  }),
});

@ApiTags('Work - Task Dependencies')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId')
export class TaskDependencyController {
  constructor(private readonly service: TaskDependencyService) {}

  @Get('tasks/:taskId/dependencies')
  @ResponseMessage('Lấy danh sách phụ thuộc của công việc thành công')
  @ApiOperation({ summary: 'Prerequisites, dependents and blocked state of a task' })
  get(@Param('projectId') projectId: string, @Param('taskId') taskId: string) {
    return this.service.get(projectId, taskId);
  }

  @Put('tasks/:taskId/dependencies')
  @ProjectRoles(...WORK_ROLES.contributors)
  @ProjectPermissions(TASK_UPDATE_PERMISSION)
  @ResponseMessage('Cập nhật phụ thuộc công việc thành công')
  @logDependencies
  @ApiOperation({ summary: 'Replace the prerequisites of a task (Owner or task assignee)' })
  @ApiResponse({ status: 400, description: 'Self dependency or prerequisite not in project' })
  @ApiResponse({ status: 409, description: 'Would create a dependency cycle' })
  set(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: SetDependenciesDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.set(projectId, taskId, dto.prerequisiteTaskIds, access);
  }

  @Delete('tasks/:taskId/dependencies/:prerequisiteTaskId')
  @ProjectRoles(...WORK_ROLES.contributors)
  @ProjectPermissions(TASK_UPDATE_PERMISSION)
  @ResponseMessage('Gỡ phụ thuộc công việc thành công')
  @logDependencies
  @ApiOperation({ summary: 'Remove one prerequisite from a task' })
  remove(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('prerequisiteTaskId') prerequisiteTaskId: string,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.remove(projectId, taskId, prerequisiteTaskId, access);
  }

  @Get('dependencies/blocked')
  @ResponseMessage('Lấy danh sách công việc đang bị chặn bởi phụ thuộc thành công')
  @ApiOperation({ summary: 'Tasks currently blocked by unfinished prerequisites' })
  blocked(@Param('projectId') projectId: string) {
    return this.service.blocked(projectId);
  }

  @Get('dependencies/issues')
  @ResponseMessage('Lấy danh sách vấn đề phụ thuộc công việc thành công')
  @ApiOperation({ summary: 'Invalid dependencies and effects of deleted/reopened prerequisites' })
  issues(@Param('projectId') projectId: string) {
    return this.service.issues(projectId);
  }
}
