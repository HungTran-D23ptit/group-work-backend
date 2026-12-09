import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiGatewayTimeoutResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  ProjectAccessContext,
  ProjectRole,
} from '../../common/access/project-access.types';
import { ProjectAccess, RequireExistingProject } from '../../common/decorators/project-access.decorator';
import { RequireActiveProject } from '../../common/decorators/active-project.decorator';
import { ProjectPermissions } from '../../common/decorators/project-permissions.decorator';
import { ProjectRoles } from '../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../common/guards/project-membership.guard';
import {
  AssignTaskDto,
  CreateTaskDto,
  DeleteTaskQueryDto,
  ProjectMyTasksDto,
  ReopenTaskDto,
  TaskCalendarDto,
  TaskFilterDto,
  TaskPageDto,
  TaskTimelineDto,
  UpdateTaskDto,
} from './task.dto';
import { TasksService } from './tasks.service';
import { TaskQueryService } from './task-query.service';
import { MyTasksResponseDto, TaskTimelineResponseDto } from './task-view.dto';

@ApiTags('Work - Tasks')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId')
export class TasksController {
  constructor(
    private readonly tasks: TasksService,
    private readonly query: TaskQueryService,
  ) {}

  @Get('tasks')
  @ResponseMessage('Lấy danh sách công việc dự án thành công')
  @ApiOperation({
    summary: 'List project tasks matching the combined filters',
    description: 'Use view=list to sort or group rows. Undated tasks appear last.',
  })
  list(@Param('projectId') projectId: string, @Query() dto: TaskFilterDto) {
    return this.query.list(projectId, dto);
  }

  @Post('tasks')
  @RequireActiveProject()
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ProjectPermissions('task.create')
  @ResponseMessage('Tạo công việc thành công')
  @ApiOperation({ summary: 'Create a task with one assignee and a due date' })
  create(
    @Param('projectId') projectId: string,
    @Body() dto: CreateTaskDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.tasks.create(projectId, dto, access);
  }

  @Get('tasks/:taskId')
  @ResponseMessage('Lấy chi tiết công việc thành công')
  @ApiOperation({ summary: 'Read a task and its unfinished prerequisites' })
  detail(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
  ) {
    return this.tasks.detail(projectId, taskId);
  }

  @Patch('tasks/:taskId')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ProjectPermissions('task.update')
  @ResponseMessage('Cập nhật công việc thành công')
  @ApiOperation({
    summary: 'Update allowed task fields using its current version',
  })
  update(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: UpdateTaskDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.tasks.update(projectId, taskId, dto, access);
  }

  @Get('task-calendar')
  @ResponseMessage('Lấy lịch công việc dự án thành công')
  @ApiOperation({
    summary: 'List tasks overlapping a date range in this project',
  })
  calendar(
    @Param('projectId') projectId: string,
    @Query() dto: TaskCalendarDto,
  ) {
    return this.query.calendar(projectId, dto);
  }

  @Get('my-tasks')
  @RequireExistingProject()
  @ResponseMessage('Lấy danh sách công việc của bạn trong dự án thành công')
  @ApiTags('Work - My Tasks')
  @ApiOperation({
    summary: 'List tasks assigned to the current user in this project',
    description: 'Sort by due date with undated tasks last.',
  })
  @ApiOkResponse({ type: MyTasksResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid filter or date range' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
  @ApiForbiddenResponse({ description: 'The caller cannot view the project' })
  @ApiServiceUnavailableResponse({ description: 'A required service is unavailable' })
  @ApiGatewayTimeoutResponse({ description: 'A required service timed out' })
  myTasks(
    @Param('projectId') projectId: string,
    @Query() dto: ProjectMyTasksDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.query.projectMyTasks(projectId, access.userId, dto);
  }

  @Get('timeline')
  @RequireExistingProject()
  @ResponseMessage('Lấy tiến độ dòng thời gian dự án thành công')
  @ApiTags('Work - Timeline')
  @ApiOperation({
    summary: 'Read a project task timeline and its unscheduled tasks',
    description: 'Send view and anchor, or send from and to. Dates are inclusive Vietnam calendar days.',
  })
  @ApiOkResponse({ type: TaskTimelineResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid or ambiguous dates, view, or pagination' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
  @ApiForbiddenResponse({ description: 'The caller cannot view the project' })
  @ApiServiceUnavailableResponse({ description: 'A required service is unavailable' })
  @ApiGatewayTimeoutResponse({ description: 'A required service timed out' })
  timeline(@Param('projectId') projectId: string, @Query() dto: TaskTimelineDto) {
    return this.query.timeline(projectId, dto);
  }

  @Get('tasks/:taskId/history')
  @ResponseMessage('Lấy lịch sử thay đổi công việc thành công')
  @ApiOperation({ summary: 'Read versioned task changes, newest first' })
  history(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Query() dto: TaskPageDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.tasks.history(projectId, taskId, dto, access);
  }

  @Patch('tasks/:taskId/assignee')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ProjectPermissions('task.update')
  @ResponseMessage('Giao hoặc bàn giao công việc thành công')
  @ApiOperation({
    summary: 'Assign or hand over a task using its current version',
  })
  assign(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: AssignTaskDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.tasks.assign(projectId, taskId, dto, access);
  }

  @Delete('tasks/:taskId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('task.delete')
  @ApiOperation({ summary: 'Soft-delete a task after checking its references' })
  remove(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Query() dto: DeleteTaskQueryDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.tasks.remove(projectId, taskId, dto.version, access);
  }

  @Post('tasks/:taskId/reopen')
  @RequireActiveProject()
  @HttpCode(HttpStatus.OK)
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('task.reopen')
  @ResponseMessage('Mở lại công việc thành công')
  @ApiOperation({ summary: 'Reopen a completed task with a reason' })
  reopen(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: ReopenTaskDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.tasks.reopen(projectId, taskId, dto, access);
  }
}
