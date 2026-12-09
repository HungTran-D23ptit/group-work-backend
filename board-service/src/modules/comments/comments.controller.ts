import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProjectAccessContext, ProjectRole } from '../../common/access/project-access.types';
import { ProjectAccess } from '../../common/decorators/project-access.decorator';
import { ProjectRoles } from '../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../common/guards/project-membership.guard';
import { DeleteTaskQueryDto, TaskPageDto } from '../tasks/task.dto';
import { CreateCommentDto, UpdateCommentDto } from './comment.dto';
import { CommentsService } from './comments.service';

@ApiTags('Work - Comments')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId/tasks/:taskId/comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get()
  @ResponseMessage('Lấy danh sách bình luận công việc thành công')
  @ApiOperation({ summary: 'List task comments, newest first' })
  list(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Query() query: TaskPageDto,
  ) {
    return this.comments.list(projectId, taskId, query);
  }

  @Post()
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ResponseMessage('Thêm bình luận thành công')
  @ApiOperation({ summary: 'Post a comment as the authenticated user' })
  create(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() dto: CreateCommentDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.comments.create(projectId, taskId, dto, access);
  }

  @Patch(':commentId')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ResponseMessage('Cập nhật bình luận thành công')
  @ApiOperation({ summary: 'Edit your own comment using its current version' })
  update(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('commentId') commentId: string,
    @Body() dto: UpdateCommentDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.comments.update(projectId, taskId, commentId, dto, access);
  }

  @Delete(':commentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ApiOperation({ summary: 'Delete your own comment using its current version' })
  remove(
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('commentId') commentId: string,
    @Query() query: DeleteTaskQueryDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.comments.remove(projectId, taskId, commentId, query.version, access);
  }
}
