import { Controller, Get, Headers, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../common/response-message.decorator';
import { ProjectMembershipService } from './project-membership.service';

@ApiTags('Projects')
@ApiBearerAuth()
@Controller('workspaces')
export class WorkspaceProjectsController {
  constructor(private readonly memberships: ProjectMembershipService) {}

  @Get('projects/mine')
  @ResponseMessage('Lấy danh sách mã dự án của bạn thành công')
  @ApiOperation({ summary: 'List project IDs accessible to the authenticated user across workspaces' })
  getAllMyProjects(@Headers('authorization') authorization?: string) {
    return this.memberships.getMyProjects(authorization);
  }

  @Get(':workspaceId/projects/mine')
  @ResponseMessage('Lấy danh sách mã dự án trong workspace thành công')
  @ApiOperation({ summary: 'List workspace project IDs accessible to the authenticated user' })
  getMyProjects(
    @Param('workspaceId') workspaceId: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.memberships.getMyProjects(authorization, workspaceId);
  }
}
