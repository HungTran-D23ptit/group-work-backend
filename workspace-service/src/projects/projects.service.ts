import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthClientService } from '../common/auth-client.service';
import { BoardClientService } from '../common/board-client.service';
import {
  CreateProjectDto,
  UpdateProjectDto,
  UpdateProjectPoliciesDto,
} from '../dtos/project.dto';
import {
  WorkspaceDocument,
  WorkspaceEntity,
} from '../schemas/workspace.schema';
import { ProjectDocument, ProjectEntity } from '../schemas/project.schema';
import {
  ProjectMemberDocument,
  ProjectMemberEntity,
  ProjectRole,
} from '../schemas/project-member.schema';
import { PROJECT_PERMISSION } from './project-permissions.constants';
import { ProjectRolesService } from './project-roles.service';

@Injectable()
export class ProjectsService {
  constructor(
    @InjectModel(WorkspaceEntity.name)
    private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(ProjectEntity.name)
    private readonly projectModel: Model<ProjectDocument>,
    @InjectModel(ProjectMemberEntity.name)
    private readonly memberModel: Model<ProjectMemberDocument>,
    private readonly authClient: AuthClientService,
    private readonly boardClient: BoardClientService,
    private readonly projectRoles: ProjectRolesService,
  ) {}

  async createProject(
    authorization: string | undefined,
    dto: CreateProjectDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    if (!Types.ObjectId.isValid(dto.workspaceId)) {
      throw new BadRequestException('workspaceId không hợp lệ');
    }

    const wsObjectId = new Types.ObjectId(dto.workspaceId);
    const workspace = await this.workspaceModel
      .findOne({ _id: wsObjectId, deletedAt: null })
      .lean()
      .exec();
    if (!workspace) {
      throw new NotFoundException('Không tìm thấy workspace');
    }

    const isWorkspaceMember =
      workspace.ownerId === user.id ||
      (workspace.memberIds || []).includes(user.id);
    if (!isWorkspaceMember) {
      throw new ForbiddenException(
        'Bạn không có quyền tạo dự án trong workspace này',
      );
    }

    const identifier = dto.identifier.trim().toUpperCase();
    const duplicate = await this.projectModel
      .findOne({ workspaceId: wsObjectId, identifier, deletedAt: null })
      .lean()
      .exec();
    if (duplicate) {
      throw new ConflictException(
        `Mã dự án "${identifier}" đã tồn tại trong workspace này`,
      );
    }

    const created = await this.projectModel.create({
      workspaceId: wsObjectId,
      name: dto.name.trim(),
      identifier,
      description: dto.description?.trim() || '',
      status: 'ACTIVE',
      boardInitStatus: 'PENDING',
      ownerId: user.id,
    });

    const { ownerRole } = await this.projectRoles.ensureDefaultRoles(
      created._id,
    );

    await this.memberModel.create({
      projectId: created._id,
      userId: user.id,
      email: user.email,
      displayName: user.name,
      role: 'OWNER',
      projectRoleId: ownerRole._id,
      joinedAt: new Date(),
      deletedAt: null,
    });

    const boardInitStatus = await this.boardClient.initDefaultBoard(
      created._id.toString(),
      created.name,
    );

    if (boardInitStatus !== created.boardInitStatus) {
      created.boardInitStatus = boardInitStatus;
      await created.save();
    }

    return {
      ...created.toObject(),
      myRole: 'OWNER' as ProjectRole,
      projectRoleId: ownerRole._id.toString(),
      myPermissions: ownerRole.permissions,
    };
  }

  async listProjects(
    authorization: string | undefined,
    query: { workspaceId?: string; keyword?: string; status?: string },
  ): Promise<Record<string, unknown>[]> {
    const user = await this.authClient.verifyBearerToken(authorization);
    const memberships = await this.memberModel
      .find({ userId: user.id, deletedAt: null })
      .lean()
      .exec();

    const projectIds = memberships.map((m) => m.projectId);
    const roleMap = new Map(
      memberships.map((m) => [m.projectId.toString(), m.role]),
    );

    const filter: Record<string, unknown> = {
      _id: { $in: projectIds },
      deletedAt: null,
    };

    if (query.workspaceId) {
      if (!Types.ObjectId.isValid(query.workspaceId)) {
        return [];
      }
      filter.workspaceId = new Types.ObjectId(query.workspaceId);
    }

    if (query.status && ['ACTIVE', 'CLOSED'].includes(query.status.toUpperCase())) {
      filter.status = query.status.toUpperCase();
    }

    if (query.keyword && query.keyword.trim()) {
      const escaped = query.keyword
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { name: regex },
        { identifier: regex },
        { description: regex },
      ];
    }

    const projects = await this.projectModel
      .find(filter)
      .sort({ updatedAt: -1 })
      .lean()
      .exec();

    return projects.map((p) => ({
      ...p,
      myRole: roleMap.get(p._id.toString()) || 'VIEWER',
    }));
  }

  async getProject(projectId: string, authorization: string | undefined) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project, resolved } =
      await this.projectRoles.requireProjectPermission(
        projectId,
        user.id,
        PROJECT_PERMISSION.PROJECT_READ,
      );
    return {
      ...project.toObject(),
      myRole: resolved.role,
      projectRoleId: resolved.projectRoleId,
      roleName: resolved.roleName,
      myPermissions: resolved.permissions,
    };
  }

  async updateProject(
    projectId: string,
    authorization: string | undefined,
    dto: UpdateProjectDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project } = await this.projectRoles.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_UPDATE,
      { requireOpenProject: true },
    );

    if (dto.name !== undefined) project.name = dto.name.trim();
    if (dto.description !== undefined) project.description = dto.description.trim();
    if (dto.settings !== undefined) {
      project.settings = {
        ...project.settings,
        ...dto.settings,
      };
    }

    await project.save();
    return project.toObject();
  }

  async closeProject(projectId: string, authorization: string | undefined) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project } = await this.projectRoles.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_CLOSE,
    );

    if (project.status === 'CLOSED') {
      throw new ConflictException('Dự án đã ở trạng thái đóng');
    }

    project.status = 'CLOSED';
    project.closedAt = new Date();
    await project.save();
    return project.toObject();
  }

  async reopenProject(projectId: string, authorization: string | undefined) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project } = await this.projectRoles.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_CLOSE,
    );

    if (project.status === 'ACTIVE') {
      throw new ConflictException('Dự án đang ở trạng thái hoạt động');
    }

    project.status = 'ACTIVE';
    project.closedAt = null;
    await project.save();
    return project.toObject();
  }

  async getEvidencePolicy(
    projectId: string,
    authorization: string | undefined,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project } = await this.projectRoles.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_READ,
    );
    return {
      mode: project.evidencePolicy?.mode || 'OPTIONAL',
      supplementDeadlineHours: project.evidencePolicy?.supplementDeadlineHours,
      requireOwnerApproval:
        project.approvalPolicy?.requireOwnerApproval ?? true,
      allowSelfApproval: project.approvalPolicy?.allowSelfApproval ?? false,
    };
  }

  async updateEvidencePolicy(
    projectId: string,
    authorization: string | undefined,
    dto: UpdateProjectPoliciesDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project } = await this.projectRoles.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_POLICY_MANAGE,
      { requireOpenProject: true },
    );

    if (
      dto.mode === 'SUPPLEMENT_AFTER_APPROVAL' &&
      (!dto.supplementDeadlineHours || dto.supplementDeadlineHours <= 0)
    ) {
      throw new BadRequestException(
        'Chế độ SUPPLEMENT_AFTER_APPROVAL yêu cầu supplementDeadlineHours lớn hơn 0',
      );
    }

    project.evidencePolicy = {
      mode: dto.mode,
      ...(dto.mode === 'SUPPLEMENT_AFTER_APPROVAL'
        ? { supplementDeadlineHours: dto.supplementDeadlineHours }
        : {}),
    };

    project.approvalPolicy = {
      requireOwnerApproval:
        dto.requireOwnerApproval !== undefined
          ? dto.requireOwnerApproval
          : (project.approvalPolicy?.requireOwnerApproval ?? true),
      allowSelfApproval:
        dto.allowSelfApproval !== undefined
          ? dto.allowSelfApproval
          : (project.approvalPolicy?.allowSelfApproval ?? false),
    };

    await project.save();
    return {
      mode: project.evidencePolicy.mode,
      supplementDeadlineHours: project.evidencePolicy.supplementDeadlineHours,
      requireOwnerApproval: project.approvalPolicy.requireOwnerApproval,
      allowSelfApproval: project.approvalPolicy.allowSelfApproval,
    };
  }
}
