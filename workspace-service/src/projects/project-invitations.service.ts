import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { AuthClientService } from '../common/auth-client.service';
import { MailService } from '../common/mail.service';
import {
  AcceptInvitationDto,
  InviteMemberDto,
} from '../dtos/member-invitation.dto';
import {
  ProjectInvitationDocument,
  ProjectInvitationEntity,
} from '../schemas/project-invitation.schema';
import {
  ProjectMemberDocument,
  ProjectMemberEntity,
} from '../schemas/project-member.schema';
import { ProjectDocument, ProjectEntity } from '../schemas/project.schema';
import {
  WorkspaceDocument,
  WorkspaceEntity,
} from '../schemas/workspace.schema';
import { PROJECT_PERMISSION } from './project-permissions.constants';
import { ProjectRolesService } from './project-roles.service';

@Injectable()
export class ProjectInvitationsService {
  constructor(
    @InjectModel(ProjectInvitationEntity.name)
    private readonly invitationModel: Model<ProjectInvitationDocument>,
    @InjectModel(ProjectMemberEntity.name)
    private readonly memberModel: Model<ProjectMemberDocument>,
    @InjectModel(ProjectEntity.name)
    private readonly projectModel: Model<ProjectDocument>,
    @InjectModel(WorkspaceEntity.name)
    private readonly workspaceModel: Model<WorkspaceDocument>,
    private readonly authClient: AuthClientService,
    private readonly mailService: MailService,
    private readonly projectRoles: ProjectRolesService,
  ) {}

  async createInvitation(
    projectId: string,
    authorization: string | undefined,
    dto: InviteMemberDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project, oid } = await this.requireOwnerAndOpenProject(
      projectId,
      user.id,
    );

    const normalizedEmail = dto.email.toLowerCase().trim();
    await this.markExpiredInvitations(oid);

    const existingMember = await this.memberModel
      .findOne({
        projectId: oid,
        email: normalizedEmail,
        deletedAt: null,
      })
      .lean()
      .exec();
    if (existingMember) {
      throw new ConflictException('Email này đã là thành viên của dự án');
    }

    const existingPending = await this.invitationModel
      .findOne({
        projectId: oid,
        email: normalizedEmail,
        status: 'PENDING',
      })
      .lean()
      .exec();
    if (existingPending) {
      throw new ConflictException(
        'Đã có lời mời đang chờ xác nhận cho email này',
      );
    }

    const expiresInHours = dto.expiresInHours ?? 72;
    const expiresAt = new Date(Date.now() + expiresInHours * 3600 * 1000);
    const token = uuidv4();
    const assignedRole = await this.projectRoles.resolveRoleForAssignment(
      oid,
      dto,
    );
    const role = assignedRole.baseRole as 'MEMBER' | 'VIEWER';

    const invitation = await this.invitationModel.create({
      projectId: oid,
      email: normalizedEmail,
      role,
      projectRoleId: assignedRole._id,
      token,
      invitedBy: user.id,
      inviterName: user.name || null,
      inviterEmail: user.email || null,
      status: 'PENDING',
      expiresAt,
      acceptedAt: null,
    });

    const emailSent = await this.mailService.sendProjectInvitation({
      to: normalizedEmail,
      projectName: project.name,
      role: assignedRole.name,
      token,
      expiresAt,
      inviterName: user.name,
      inviterEmail: user.email,
    });

    return {
      ...invitation.toObject(),
      roleName: assignedRole.name,
      emailSent,
    };
  }

  async listInvitations(projectId: string, authorization: string | undefined) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { oid } = await this.requireOwner(projectId, user.id);

    await this.markExpiredInvitations(oid);

    return this.invitationModel
      .find({ projectId: oid })
      .sort({ createdAt: -1 })
      .lean()
      .exec();
  }

  async previewInvitation(token: string | undefined) {
    const cleanToken = (token || '').trim();
    if (!cleanToken) {
      throw new BadRequestException('Thiếu mã lời mời');
    }

    const invitation = await this.invitationModel
      .findOne({ token: cleanToken })
      .exec();
    if (!invitation) {
      throw new NotFoundException('Lời mời không tồn tại hoặc liên kết không hợp lệ');
    }

    if (
      invitation.status === 'PENDING' &&
      invitation.expiresAt.getTime() < Date.now()
    ) {
      invitation.status = 'EXPIRED';
      await invitation.save();
    }

    const project = await this.projectModel
      .findOne({ _id: invitation.projectId, deletedAt: null })
      .lean()
      .exec();

    const roleName = await this.resolveInvitationRoleName(
      invitation.projectId,
      invitation.projectRoleId,
      invitation.role,
    );

    return {
      projectName: project?.name || 'Dự án đã bị xóa',
      projectStatus: project?.status || 'DELETED',
      roleName,
      invitedEmail: invitation.email,
      inviterName: invitation.inviterName || null,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
    };
  }

  async listMyPendingInvitations(authorization: string | undefined) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const normalizedEmail = (user.email || '').toLowerCase().trim();
    if (!normalizedEmail) {
      return [];
    }

    await this.invitationModel
      .updateMany(
        {
          email: normalizedEmail,
          status: 'PENDING',
          expiresAt: { $lt: new Date() },
        },
        { $set: { status: 'EXPIRED' } },
      )
      .exec();

    const invitations = await this.invitationModel
      .find({
        email: normalizedEmail,
        status: 'PENDING',
      })
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    if (invitations.length === 0) {
      return [];
    }

    const projectIds = invitations.map((inv) => inv.projectId);
    const projects = await this.projectModel
      .find({ _id: { $in: projectIds }, deletedAt: null, status: { $ne: 'CLOSED' } })
      .lean()
      .exec();
    const projectMap = new Map(projects.map((p) => [p._id.toString(), p]));

    const results = [];
    for (const inv of invitations) {
      const project = projectMap.get(inv.projectId.toString());
      if (!project) continue;
      const roleName = await this.resolveInvitationRoleName(
        inv.projectId,
        inv.projectRoleId,
        inv.role,
      );
      results.push({
        _id: inv._id.toString(),
        projectId: inv.projectId.toString(),
        projectName: project.name,
        projectIdentifier: project.identifier,
        email: inv.email,
        role: inv.role,
        roleName,
        inviterName: inv.inviterName || null,
        inviterEmail: inv.inviterEmail || null,
        token: inv.token,
        status: inv.status,
        expiresAt: inv.expiresAt,
      });
    }

    return results;
  }

  async declineInvitation(
    invitationId: string,
    authorization: string | undefined,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    if (!Types.ObjectId.isValid(invitationId)) {
      throw new NotFoundException('Không tìm thấy lời mời');
    }
    const invitation = await this.invitationModel
      .findOne({ _id: new Types.ObjectId(invitationId) })
      .exec();
    if (!invitation) {
      throw new NotFoundException('Không tìm thấy lời mời');
    }

    const normalizedEmail = (user.email || '').toLowerCase().trim();
    if (!normalizedEmail || invitation.email !== normalizedEmail) {
      throw new ForbiddenException(
        'Bạn chỉ có thể từ chối lời mời gửi tới email của mình',
      );
    }

    if (invitation.status === 'ACCEPTED') {
      throw new ConflictException('Lời mời này đã được chấp nhận trước đó');
    }
    if (invitation.status === 'REVOKED') {
      throw new ConflictException('Lời mời này đã bị thu hồi');
    }
    if (invitation.status === 'DECLINED') {
      return { declined: true, invitationId };
    }
    if (
      invitation.status === 'EXPIRED' ||
      invitation.expiresAt.getTime() < Date.now()
    ) {
      if (invitation.status !== 'EXPIRED') {
        invitation.status = 'EXPIRED';
        await invitation.save();
      }
      throw new GoneException('Lời mời đã hết hạn');
    }

    invitation.status = 'DECLINED';
    await invitation.save();
    return { declined: true, invitationId };
  }

  private async resolveInvitationRoleName(
    projectId: Types.ObjectId,
    projectRoleId: Types.ObjectId | null | undefined,
    fallbackRole: 'MEMBER' | 'VIEWER',
  ): Promise<string> {
    const fallbackLabel =
      fallbackRole === 'VIEWER' ? 'Người xem (Viewer)' : 'Thành viên (Member)';
    try {
      const resolved = await this.projectRoles.resolveRoleForAssignment(
        projectId,
        {
          projectRoleId: projectRoleId?.toString(),
          role: fallbackRole,
        },
      );
      return resolved?.name || fallbackLabel;
    } catch {
      return fallbackLabel;
    }
  }

  async acceptInvitation(
    authorization: string | undefined,
    dto: AcceptInvitationDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const invitation = await this.invitationModel
      .findOne({ token: dto.token.trim() })
      .exec();
    if (!invitation) {
      throw new NotFoundException('Lời mời không tồn tại hoặc mã không hợp lệ');
    }

    if (invitation.status === 'REVOKED') {
      throw new ConflictException('Lời mời này đã bị thu hồi');
    }
    if (invitation.status === 'DECLINED') {
      throw new ConflictException('Lời mời này đã bị từ chối');
    }
    if (invitation.status === 'ACCEPTED') {
      throw new ConflictException('Lời mời này đã được chấp nhận trước đó');
    }
    if (
      invitation.status === 'EXPIRED' ||
      invitation.expiresAt.getTime() < Date.now()
    ) {
      if (invitation.status !== 'EXPIRED') {
        invitation.status = 'EXPIRED';
        await invitation.save();
      }
      throw new GoneException('Lời mời đã hết hạn');
    }

    if (user.email && invitation.email !== user.email.toLowerCase()) {
      throw new ForbiddenException(
        `Lời mời này dành cho email ${invitation.email}, hiện bạn đang đăng nhập bằng ${user.email}. Vui lòng đăng xuất và đăng nhập hoặc đăng ký bằng đúng email được mời.`,
      );
    }

    const project = await this.projectModel
      .findOne({ _id: invitation.projectId, deletedAt: null })
      .lean()
      .exec();
    if (!project) {
      throw new NotFoundException('Dự án không còn tồn tại');
    }
    if (project.status === 'CLOSED') {
      throw new ConflictException('Dự án đã đóng, không thể tham gia lúc này');
    }

    await this.memberModel.findOneAndUpdate(
      { projectId: invitation.projectId, userId: user.id },
      {
        $set: {
          projectId: invitation.projectId,
          userId: user.id,
          email: user.email || invitation.email,
          displayName: user.name,
          role: invitation.role,
          projectRoleId: invitation.projectRoleId ?? null,
          joinedAt: new Date(),
          deletedAt: null,
        },
      },
      { upsert: true, new: true },
    );

    await this.workspaceModel.updateOne(
      { _id: project.workspaceId },
      { $addToSet: { memberIds: user.id } },
    );

    invitation.status = 'ACCEPTED';
    invitation.acceptedAt = new Date();
    await invitation.save();

    return {
      accepted: true,
      projectId: invitation.projectId.toString(),
      role: invitation.role,
      projectRoleId: invitation.projectRoleId
        ? invitation.projectRoleId.toString()
        : null,
      userId: user.id,
    };
  }

  async resendInvitation(
    projectId: string,
    invitationId: string,
    authorization: string | undefined,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project, oid } = await this.requireOwnerAndOpenProject(
      projectId,
      user.id,
    );

    if (!Types.ObjectId.isValid(invitationId)) {
      throw new NotFoundException('Không tìm thấy lời mời');
    }
    const invitation = await this.invitationModel
      .findOne({ _id: new Types.ObjectId(invitationId), projectId: oid })
      .exec();
    if (!invitation) {
      throw new NotFoundException('Không tìm thấy lời mời');
    }
    if (invitation.status === 'ACCEPTED') {
      throw new ConflictException('Không thể gửi lại lời mời đã được chấp nhận');
    }
    if (invitation.status === 'REVOKED') {
      throw new ConflictException('Không thể gửi lại lời mời đã bị thu hồi');
    }

    invitation.token = uuidv4();
    invitation.status = 'PENDING';
    invitation.inviterName = user.name || invitation.inviterName || null;
    invitation.inviterEmail = user.email || invitation.inviterEmail || null;
    invitation.expiresAt = new Date(Date.now() + 72 * 3600 * 1000);
    await invitation.save();

    const roleLabel = await this.resolveInvitationRoleName(
      oid,
      invitation.projectRoleId,
      invitation.role,
    );

    const emailSent = await this.mailService.sendProjectInvitation({
      to: invitation.email,
      projectName: project.name,
      role: roleLabel,
      token: invitation.token,
      expiresAt: invitation.expiresAt,
      inviterName: user.name,
      inviterEmail: user.email,
    });

    return {
      ...invitation.toObject(),
      emailSent,
    };
  }

  async revokeInvitation(
    projectId: string,
    invitationId: string,
    authorization: string | undefined,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { oid } = await this.requireOwnerAndOpenProject(projectId, user.id);

    if (!Types.ObjectId.isValid(invitationId)) {
      throw new NotFoundException('Không tìm thấy lời mời');
    }
    const invitation = await this.invitationModel
      .findOne({ _id: new Types.ObjectId(invitationId), projectId: oid })
      .exec();
    if (!invitation) {
      throw new NotFoundException('Không tìm thấy lời mời');
    }
    if (invitation.status === 'ACCEPTED') {
      throw new ConflictException('Không thể thu hồi lời mời đã được chấp nhận');
    }

    invitation.status = 'REVOKED';
    await invitation.save();
    return invitation.toObject();
  }

  private async markExpiredInvitations(projectId: Types.ObjectId) {
    await this.invitationModel
      .updateMany(
        {
          projectId,
          status: 'PENDING',
          expiresAt: { $lt: new Date() },
        },
        { $set: { status: 'EXPIRED' } },
      )
      .exec();
  }

  private async requireOwner(projectId: string, userId: string) {
    const { project, oid } = await this.projectRoles.requireProjectPermission(
      projectId,
      userId,
      PROJECT_PERMISSION.MEMBER_INVITE,
    );
    return { project, oid };
  }

  private async requireOwnerAndOpenProject(projectId: string, userId: string) {
    const result = await this.requireOwner(projectId, userId);
    if (result.project.status === 'CLOSED') {
      throw new ConflictException('Dự án đang đóng (chỉ đọc)');
    }
    return result;
  }
}

