import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProjectAccessContext, ProjectRole } from '../../common/access/project-access.types';
import { RequireActiveProject } from '../../common/decorators/active-project.decorator';
import { ProjectAccess } from '../../common/decorators/project-access.decorator';
import { ProjectRoles } from '../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../common/guards/project-membership.guard';
import { CreateChecklistItemDto, UpdateChecklistItemDto } from './checklist.dto';
import { ChecklistService } from './checklist.service';
import { DeleteTaskQueryDto } from './task.dto';

@ApiTags('Work - Checklist')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId/tasks/:taskId/checklist')
export class ChecklistController {
  constructor(private readonly checklist: ChecklistService) {}

  @Get()
  @ResponseMessage('Lấy danh sách checklist công việc thành công')
  @ApiOperation({ summary: 'Read task checklist and progress' })
  list(@Param('projectId') projectId: string, @Param('taskId') taskId: string) {
    return this.checklist.list(projectId, taskId);
  }

  @Post()
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @RequireActiveProject()
  @ResponseMessage('Thêm mục checklist thành công')
  @ApiOperation({ summary: 'Add a checklist item' })
  create(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: CreateChecklistItemDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.checklist.create(projectId, taskId, dto, access);
  }

  @Patch(':itemId')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @RequireActiveProject()
  @ResponseMessage('Cập nhật mục checklist thành công')
  @ApiOperation({ summary: 'Edit a checklist item or change its completion' })
  update(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateChecklistItemDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.checklist.update(projectId, taskId, itemId, dto, access);
  }

  @Delete(':itemId')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @RequireActiveProject()
  @ResponseMessage('Xóa mục checklist thành công')
  @ApiOperation({ summary: 'Delete a checklist item and recalculate progress' })
  remove(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('itemId') itemId: string,
    @Query() query: DeleteTaskQueryDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.checklist.remove(projectId, taskId, itemId, query.version, access);
  }
}
