import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth, ApiConflictResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags,
} from '@nestjs/swagger';
import { ProjectAccessContext, ProjectRole } from '../../common/access/project-access.types';
import { RequireActiveProject } from '../../common/decorators/active-project.decorator';
import { ProjectAccess } from '../../common/decorators/project-access.decorator';
import { ProjectPermissions } from '../../common/decorators/project-permissions.decorator';
import { ProjectRoles } from '../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../common/guards/project-membership.guard';
import { TaskPlacementDto } from '../tasks/task.dto';
import {
  CreateColumnDto,
  DeleteColumnQueryDto,
  KanbanColumnTasksQueryDto,
  KanbanQueryDto,
  RenameColumnDto,
  ReorderColumnsDto,
} from './kanban.dto';
import { KanbanService } from './kanban.service';

@ApiTags('Work - Kanban')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId')
export class KanbanController {
  constructor(private readonly kanban: KanbanService) {}

  @Get('kanban')
  @ResponseMessage('Lấy dữ liệu bảng Kanban thành công')
  @ApiOperation({ summary: 'Read the board and the first page of cards in each column' })
  board(@Param('projectId') projectId: string, @Query() query: KanbanQueryDto) {
    return this.kanban.board(projectId, query.cardsPerColumn);
  }

  @Get('kanban/columns/:columnId/tasks')
  @ResponseMessage('Lấy danh sách thẻ trong cột Kanban thành công')
  @ApiOperation({ summary: 'Read the next page of cards in one Kanban column' })
  @ApiOkResponse({ description: 'Column ID, cards, and the next cursor' })
  @ApiConflictResponse({ description: 'The card used by the cursor has left this column' })
  columnTasks(
    @Param('projectId') projectId: string,
    @Param('columnId') columnId: string,
    @Query() query: KanbanColumnTasksQueryDto,
  ) {
    return this.kanban.columnTasks(projectId, columnId, query.limit, query.cursor);
  }

  @Post('kanban/columns')
  @RequireActiveProject()
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('kanban.manage')
  @ResponseMessage('Tạo cột Kanban thành công')
  @ApiOperation({ summary: 'Add a column to a workflow status group' })
  create(@Param('projectId') projectId: string, @Body() dto: CreateColumnDto) {
    return this.kanban.createColumn(projectId, dto);
  }

  @Patch('kanban/columns/:columnId')
  @RequireActiveProject()
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('kanban.manage')
  @ResponseMessage('Đổi tên cột Kanban thành công')
  @ApiOperation({ summary: 'Rename a column within its workflow group' })
  rename(@Param('projectId') projectId: string, @Param('columnId') columnId: string, @Body() dto: RenameColumnDto) {
    return this.kanban.renameColumn(projectId, columnId, dto);
  }

  @Put('kanban/columns/order')
  @RequireActiveProject()
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('kanban.manage')
  @ResponseMessage('Cập nhật thứ tự cột Kanban thành công')
  @ApiOperation({ summary: 'Replace the display order of all columns' })
  reorder(@Param('projectId') projectId: string, @Body() dto: ReorderColumnsDto) {
    return this.kanban.reorderColumns(projectId, dto);
  }

  @Delete('kanban/columns/:columnId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireActiveProject()
  @ProjectRoles(ProjectRole.OWNER)
  @ProjectPermissions('kanban.manage')
  @ApiOperation({ summary: 'Delete an empty column while keeping every workflow group' })
  @ApiNoContentResponse({ description: 'Column deleted' })
  @ApiConflictResponse({ description: 'Board version changed, column contains tasks, or status group would be empty' })
  remove(@Param('projectId') projectId: string, @Param('columnId') columnId: string, @Query() dto: DeleteColumnQueryDto) {
    return this.kanban.deleteColumn(projectId, columnId, dto.boardVersion);
  }

  @Patch('tasks/:taskId/placement')
  @RequireActiveProject()
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ProjectPermissions('task.update')
  @ResponseMessage('Di chuyển vị trí công việc trên bảng Kanban thành công')
  @ApiOperation({
    summary: 'Move a task to a column and position using its current version',
    description: 'Submit, review or reopen through the corresponding task workflow when required.',
  })
  @ApiOkResponse({ description: 'Updated card with placement, status and version' })
  @ApiConflictResponse({
    description: 'Project, task version, prerequisites, anchor card, or workflow prevents the move. See code in the response.',
  })
  move(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: TaskPlacementDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.kanban.moveTask(projectId, taskId, dto, access);
  }
}
