import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { ResponseMessage } from '../common/response-message.decorator';
import {
  TransferOwnershipDto,
  UpdateMemberRoleDto,
} from '../dtos/member-invitation.dto';
import { ProjectMembershipService } from './project-membership.service';

@ApiTags('Project Members & Permissions')
@ApiBearerAuth()
@Controller('projects/:projectId/members')
export class ProjectMembershipController {
  constructor(private readonly memberships: ProjectMembershipService) {}

  @Get('me')
  @ResponseMessage('Lấy thông tin quyền thành viên trong dự án thành công')
  @ApiOperation({
    summary:
      'Kiểm tra vai trò thành viên hiện tại trong dự án (dùng cho phân quyền liên service)',
  })
  @ApiQuery({ name: 'includeProjectStatus', required: false, type: Boolean })
  @ApiQuery({ name: 'requireExistingProject', required: false, type: Boolean })
  getMyMembership(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
    @Query('includeProjectStatus') includeProjectStatus?: string,
    @Query('requireExistingProject') requireExistingProject?: string,
  ) {
    return this.memberships.getMyMembership(
      projectId,
      authorization,
      includeProjectStatus === 'true',
      requireExistingProject === 'true',
    );
  }

  @Get('by-user/:userId')
  @ResponseMessage('Tra cứu vai trò thành viên thành công')
  @ApiOperation({
    summary: 'Tra cứu vai trò thành viên theo userId (chỉ Owner)',
  })
  getMember(
    @Param('projectId') projectId: string,
    @Param('userId') userId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.memberships.getMember(projectId, userId, authorization);
  }

  @Get()
  @ResponseMessage('Lấy danh sách thành viên dự án thành công')
  @ApiOperation({ summary: 'Lấy danh sách thành viên và vai trò theo dự án' })
  listMembers(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.memberships.listMembers(projectId, authorization);
  }

  @Post('transfer-ownership')
  @ResponseMessage('Chuyển quyền chủ sở hữu dự án thành công')
  @ApiOperation({
    summary: 'Chuyển quyền Owner cho thành viên khác trong dự án',
  })
  transferOwnership(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: TransferOwnershipDto,
  ) {
    return this.memberships.transferOwnership(projectId, authorization, dto);
  }

  @Post('leave')
  @ResponseMessage('Rời dự án thành công')
  @ApiOperation({
    summary: 'Thành viên tự rời dự án (chặn nếu là Owner chưa chuyển quyền)',
  })
  leaveProject(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.memberships.leaveProject(projectId, authorization);
  }

  @Patch(':userId/role')
  @ResponseMessage('Đổi vai trò thành viên thành công')
  @ApiOperation({ summary: 'Đổi vai trò thành viên trong dự án (chỉ Owner)' })
  updateMemberRole(
    @Param('projectId') projectId: string,
    @Param('userId') userId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.memberships.updateMemberRole(
      projectId,
      userId,
      authorization,
      dto,
    );
  }

  @Delete(':userId')
  @ResponseMessage('Loại thành viên khỏi dự án thành công')
  @ApiOperation({
    summary:
      'Loại thành viên khỏi dự án và kiểm tra task còn được giao qua board-service',
  })
  removeMember(
    @Param('projectId') projectId: string,
    @Param('userId') userId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.memberships.removeMember(projectId, userId, authorization);
  }
}
