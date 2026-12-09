import {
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
  CreateWorkspaceDto,
  UpdatePreferenceDto,
  UpdateWorkspaceDto,
} from '../dtos/workspace.dto';
import {
  UserPreferenceDocument,
  UserPreferenceEntity,
} from '../schemas/user-preference.schema';
import {
  WorkspaceDocument,
  WorkspaceEntity,
} from '../schemas/workspace.schema';
import { ProjectDocument, ProjectEntity } from '../schemas/project.schema';
import {
  ProjectMemberDocument,
  ProjectMemberEntity,
} from '../schemas/project-member.schema';

@Injectable()
export class WorkspacesService {
  constructor(
    @InjectModel(UserPreferenceEntity.name)
    private readonly preferenceModel: Model<UserPreferenceDocument>,
    @InjectModel(WorkspaceEntity.name)
    private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(ProjectEntity.name)
    private readonly projectModel: Model<ProjectDocument>,
    @InjectModel(ProjectMemberEntity.name)
    private readonly memberModel: Model<ProjectMemberDocument>,
    private readonly authClient: AuthClientService,
    private readonly boardClient: BoardClientService,
  ) {}

  async getMyPreferences(authorization: string | undefined) {
    const user = await this.authClient.verifyBearerToken(authorization);
    let pref = await this.preferenceModel.findOne({ userId: user.id }).lean().exec();
    if (!pref) {
      const created = await this.preferenceModel.create({ userId: user.id });
      pref = created.toObject();
    }
    return pref;
  }

  async updateMyPreferences(
    authorization: string | undefined,
    dto: UpdatePreferenceDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const updated = await this.preferenceModel
      .findOneAndUpdate(
        { userId: user.id },
        { $set: { ...dto, userId: user.id } },
        { upsert: true, new: true },
      )
      .lean()
      .exec();
    return updated;
  }

  async createWorkspace(
    authorization: string | undefined,
    dto: CreateWorkspaceDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const slug = this.normalizeSlug(dto.slug || dto.name);
    const existing = await this.workspaceModel
      .findOne({ slug, deletedAt: null })
      .lean()
      .exec();
    if (existing) {
      throw new ConflictException('Slug workspace đã tồn tại');
    }

    const created = await this.workspaceModel.create({
      name: dto.name.trim(),
      slug,
      description: dto.description?.trim() || '',
      logoUrl: dto.logoUrl || null,
      ownerId: user.id,
      memberIds: [user.id],
    });
    return created.toObject();
  }

  async listWorkspaces(
    authorization: string | undefined,
    keyword?: string,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    return this.queryWorkspacesForUser(user.id, keyword);
  }

  private queryWorkspacesForUser(userId: string, keyword?: string) {
    const filter: Record<string, unknown> = {
      deletedAt: null,
      $or: [{ ownerId: userId }, { memberIds: userId }],
    };

    if (keyword && keyword.trim()) {
      const regex = new RegExp(this.escapeRegex(keyword.trim()), 'i');
      filter.$and = [
        { $or: [{ ownerId: userId }, { memberIds: userId }] },
        { $or: [{ name: regex }, { slug: regex }, { description: regex }] },
      ];
      delete filter.$or;
    }

    return this.workspaceModel
      .find(filter)
      .sort({ createdAt: -1 })
      .lean()
      .exec();
  }

  async getWorkspace(
    workspaceId: string,
    authorization: string | undefined,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    if (!Types.ObjectId.isValid(workspaceId)) {
      throw new NotFoundException('Không tìm thấy workspace');
    }
    const workspace = await this.workspaceModel
      .findOne({ _id: new Types.ObjectId(workspaceId), deletedAt: null })
      .lean()
      .exec();
    if (!workspace) {
      throw new NotFoundException('Không tìm thấy workspace');
    }
    const isMember =
      workspace.ownerId === user.id ||
      (workspace.memberIds || []).includes(user.id);
    if (!isMember) {
      throw new ForbiddenException('Bạn không có quyền truy cập workspace này');
    }
    return workspace;
  }

  async updateWorkspace(
    workspaceId: string,
    authorization: string | undefined,
    dto: UpdateWorkspaceDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    if (!Types.ObjectId.isValid(workspaceId)) {
      throw new NotFoundException('Không tìm thấy workspace');
    }
    const workspace = await this.workspaceModel
      .findOne({ _id: new Types.ObjectId(workspaceId), deletedAt: null })
      .exec();
    if (!workspace) {
      throw new NotFoundException('Không tìm thấy workspace');
    }
    if (workspace.ownerId !== user.id) {
      throw new ForbiddenException(
        'Chỉ chủ sở hữu workspace mới được cập nhật thông tin workspace',
      );
    }

    if (dto.name !== undefined) workspace.name = dto.name.trim();
    if (dto.description !== undefined) workspace.description = dto.description.trim();
    if (dto.logoUrl !== undefined) workspace.logoUrl = dto.logoUrl || null;
    await workspace.save();
    return workspace.toObject();
  }

  async getHomeOverview(
    authorization: string | undefined,
    keyword?: string,
  ): Promise<Record<string, unknown>> {
    const user = await this.authClient.verifyBearerToken(authorization);
    const trimmedKeyword = keyword?.trim() || '';
    const regex = trimmedKeyword
      ? new RegExp(this.escapeRegex(trimmedKeyword), 'i')
      : null;

    const memberships = await this.memberModel
      .find({ userId: user.id, deletedAt: null })
      .lean()
      .exec();

    const projectIds = memberships.map((m) => m.projectId);
    const roleByProject = new Map(
      memberships.map((m) => [m.projectId.toString(), m.role]),
    );

    const projectFilter: Record<string, unknown> = {
      _id: { $in: projectIds },
      deletedAt: null,
    };
    if (regex) {
      projectFilter.$or = [
        { name: regex },
        { identifier: regex },
        { description: regex },
      ];
    }

    const [workspaces, projects] = await Promise.all([
      this.queryWorkspacesForUser(user.id, trimmedKeyword || undefined),
      this.projectModel
        .find(projectFilter)
        .sort({ updatedAt: -1 })
        .lean()
        .exec(),
    ]);

    const projectCards = await Promise.all(
      projects.map(async (project) => {
        const pid = project._id.toString();
        const [memberCount, taskResult] = await Promise.all([
          this.memberModel.countDocuments({ projectId: project._id, deletedAt: null }).exec(),
          this.boardClient.getProjectTasks(pid),
        ]);

        const totalTasks = taskResult.tasks.length;
        const doneTasks = taskResult.tasks.filter(
          (t) =>
            typeof t.status === 'string' &&
            ['DONE', 'COMPLETED'].includes(t.status.toUpperCase()),
        ).length;

        return {
          ...project,
          myRole: roleByProject.get(pid) || 'VIEWER',
          memberCount,
          progress: {
            available: taskResult.available,
            totalTasks,
            doneTasks,
            completionRate:
              totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0,
          },
        };
      }),
    );

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
      },
      keyword: trimmedKeyword || null,
      workspaces,
      projects: projectCards,
      summary: {
        workspaceCount: workspaces.length,
        projectCount: projectCards.length,
        activeProjects: projectCards.filter((p) => p.status === 'ACTIVE').length,
        closedProjects: projectCards.filter((p) => p.status === 'CLOSED').length,
      },
    };
  }

  private escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private normalizeSlug(raw: string): string {
    const cleaned = raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || `workspace-${Date.now()}`;
  }
}
