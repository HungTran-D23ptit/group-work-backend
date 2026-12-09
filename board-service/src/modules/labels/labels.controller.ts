import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProjectAccessContext, ProjectRole } from '../../common/access/project-access.types';
import { ProjectAccess } from '../../common/decorators/project-access.decorator';
import { ProjectPermissions } from '../../common/decorators/project-permissions.decorator';
import { ProjectRoles } from '../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../common/guards/project-membership.guard';
import { TaskPageDto } from '../tasks/task.dto';
import { CreateLabelDto, SetTaskLabelsDto, UpdateLabelDto } from './label.dto';
import { LabelsService } from './labels.service';

@ApiTags('Work - Labels')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId')
export class LabelsController {
  constructor(private readonly labels: LabelsService) {}

  @Get('labels')
  @ResponseMessage('Lấy danh sách nhãn dự án thành công')
  @ApiOperation({ summary: 'List the project label catalog' })
  list(@Param('projectId') projectId: string, @Query() query: TaskPageDto) {
    return this.labels.list(projectId, query);
  }

  @Post('labels')
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('label.manage')
  @ResponseMessage('Tạo nhãn dự án thành công')
  @ApiOperation({ summary: 'Create a label in the project' })
  create(
    @Param('projectId') projectId: string,
    @Body() dto: CreateLabelDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.labels.create(projectId, dto, access);
  }

  @Patch('labels/:labelId')
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('label.manage')
  @ResponseMessage('Cập nhật nhãn dự án thành công')
  @ApiOperation({ summary: 'Rename or recolor a project label' })
  update(
    @Param('projectId') projectId: string,
    @Param('labelId') labelId: string,
    @Body() dto: UpdateLabelDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.labels.update(projectId, labelId, dto, access);
  }

  @Delete('labels/:labelId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('label.manage')
  @ApiOperation({ summary: 'Delete a project label and detach it from active tasks' })
  remove(
    @Param('projectId') projectId: string,
    @Param('labelId') labelId: string,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.labels.remove(projectId, labelId, access);
  }

  @Put('tasks/:taskId/labels')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ProjectPermissions('task.update')
  @ResponseMessage('Cập nhật nhãn cho công việc thành công')
  @ApiOperation({ summary: 'Replace the labels assigned to a task' })
  setTaskLabels(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: SetTaskLabelsDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.labels.setTaskLabels(projectId, taskId, dto, access);
  }
}
