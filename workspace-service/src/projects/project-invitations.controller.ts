import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../common/response-message.decorator';
import {
  AcceptInvitationDto,
  InviteMemberDto,
} from '../dtos/member-invitation.dto';
import { ProjectInvitationsService } from './project-invitations.service';

@ApiTags('Project Invitations')
@ApiBearerAuth()
@Controller('projects')
export class ProjectInvitationsController {
  constructor(private readonly invitations: ProjectInvitationsService) {}

  @Get('invitations/preview')
  @ResponseMessage('Lấy thông tin lời mời tham gia dự án thành công')
  @ApiOperation({ summary: 'Xem trước thông tin lời mời theo liên kết' })
  previewInvitation(@Query('token') token: string | undefined) {
    return this.invitations.previewInvitation(token);
  }

  @Get('invitations/me')
  @ResponseMessage('Lấy danh sách lời mời đang chờ thành công')
  @ApiOperation({ summary: 'Lấy danh sách lời mời tham gia dự án đang chờ của tài khoản hiện tại' })
  listMyPendingInvitations(
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.invitations.listMyPendingInvitations(authorization);
  }

  @Post('invitations/accept')
  @ResponseMessage('Chấp nhận lời mời tham gia dự án thành công')
  @ApiOperation({ summary: 'Xác nhận chấp nhận lời mời tham gia dự án qua token' })
  acceptInvitation(
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: AcceptInvitationDto,
  ) {
    return this.invitations.acceptInvitation(authorization, dto);
  }

  @Post('invitations/:invitationId/decline')
  @ResponseMessage('Đã từ chối lời mời tham gia dự án')
  @ApiOperation({ summary: 'Từ chối lời mời tham gia dự án' })
  declineInvitation(
    @Param('invitationId') invitationId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.invitations.declineInvitation(invitationId, authorization);
  }

  @Post(':projectId/invitations')
  @ResponseMessage('Gửi lời mời tham gia dự án thành công')
  @ApiOperation({ summary: 'Gửi lời mời tham gia dự án qua email (chỉ Owner)' })
  createInvitation(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: InviteMemberDto,
  ) {
    return this.invitations.createInvitation(projectId, authorization, dto);
  }

  @Get(':projectId/invitations')
  @ResponseMessage('Lấy danh sách lời mời tham gia dự án thành công')
  @ApiOperation({
    summary: 'Xem danh sách lời mời của dự án và tự động cập nhật lời mời hết hạn',
  })
  listInvitations(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.invitations.listInvitations(projectId, authorization);
  }

  @Post(':projectId/invitations/:invitationId/resend')
  @ResponseMessage('Gửi lại lời mời tham gia dự án thành công')
  @ApiOperation({ summary: 'Gửi lại và gia hạn lời mời tham gia dự án (chỉ Owner)' })
  resendInvitation(
    @Param('projectId') projectId: string,
    @Param('invitationId') invitationId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.invitations.resendInvitation(
      projectId,
      invitationId,
      authorization,
    );
  }

  @Delete(':projectId/invitations/:invitationId')
  @ResponseMessage('Thu hồi lời mời tham gia dự án thành công')
  @ApiOperation({ summary: 'Thu hồi lời mời tham gia dự án (chỉ Owner)' })
  revokeInvitation(
    @Param('projectId') projectId: string,
    @Param('invitationId') invitationId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.invitations.revokeInvitation(
      projectId,
      invitationId,
      authorization,
    );
  }
}

