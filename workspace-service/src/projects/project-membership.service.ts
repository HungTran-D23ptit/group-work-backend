import {
  ConflictException,
  ForbiddenException,
  GatewayTimeoutException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, mongo, Types } from 'mongoose';
import { AuthClientService } from '../common/auth-client.service';
import { BoardClientService } from '../common/board-client.service';
import {
  TransferOwnershipDto,
  UpdateMemberRoleDto,
} from '../dtos/member-invitation.dto';
import { ProjectDocument, ProjectEntity } from '../schemas/project.schema';
import {
  ProjectMemberDocument,
  ProjectMemberEntity,
  ProjectRole,
} from '../schemas/project-member.schema';
import { PROJECT_PERMISSION } from './project-permissions.constants';
import { ProjectRolesService } from './project-roles.service';

interface RawProjectMembership {
  _id?: Types.ObjectId | string;
  projectId: string | Types.ObjectId;
  userId: string | Types.ObjectId;
  email?: string;
  displayName?: string;
  role: string;
  projectRoleId?: Types.ObjectId | string | null;
  joinedAt?: Date;
  deletedAt?: Date | null;
}

interface ProjectRecord {
  _id: string | Types.ObjectId;
  status?: string;
  deletedAt?: Date | null;
}

@Injectable()
export class ProjectMembershipService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(ProjectEntity.name)
    private readonly projectModel: Model<ProjectDocument>,
    @InjectModel(ProjectMemberEntity.name)
    private readonly memberModel: Model<ProjectMemberDocument>,
    private readonly authClient: AuthClientService,
    private readonly boardClient: BoardClientService,
    private readonly projectRoles: ProjectRolesService,
  ) {}

  async getMyMembership(
    projectId: string,
    authorization: string | undefined,
    includeProjectStatus = false,
    requireExistingProject = false,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const active = await this.getActiveMembershipRecord(projectId, user.id);
    const resolved = await this.projectRoles.resolveMemberRole(
      projectId,
      active.role,
      active.projectRoleId,
    );

    const basePayload = {
      userId: user.id,
      role: resolved.role,
      projectRoleId: resolved.projectRoleId,
      roleName: resolved.roleName,
      roleCode: resolved.roleCode,
      permissions: resolved.permissions,
    };

    if (!includeProjectStatus && !requireExistingProject) {
      return basePayload;
    }

    const project = await this.getProject(projectId);
    if (requireExistingProject && !project) {
      throw new ForbiddenException('Bạn không có quyền truy cập dự án này');
    }
    if (!includeProjectStatus) {
      return basePayload;
    }
    if (
      project &&
      (typeof project.status !== 'string' || !project.status.trim())
    ) {
      throw new ServiceUnavailableException(
        'Trạng thái dự án chưa được cấu hình hợp lệ',
      );
    }
    return {
      ...basePayload,
      projectStatus: project?.status ?? null,
    };
  }

  async getMyProjects(
    authorization: string | undefined,
    workspaceId?: string,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const projects = await this.connection.db
      .collection<RawProjectMembership>('project_members')
      .aggregate<{ projectId: string }>(
        [
          {
            $match: {
              userId: this.idFilter(user.id),
              deletedAt: null,
              role: { $in: ['OWNER', 'MEMBER', 'VIEWER'] },
            },
          },
          {
            $set: {
              projectKeys: {
                $setDifference: [
                  [
                    '$projectId',
                    { $toString: '$projectId' },
                    {
                      $convert: {
                        input: '$projectId',
                        to: 'objectId',
                        onError: null,
                      },
                    },
                  ],
                  [null],
                ],
              },
            },
          },
          {
            $lookup: {
              from: 'projects',
              localField: 'projectKeys',
              foreignField: '_id',
              pipeline: [
                {
                  $match: {
                    deletedAt: null,
                    ...(workspaceId !== undefined && {
                      workspaceId: this.idFilter(workspaceId),
                    }),
                  },
                },
                { $project: { _id: 1 } },
              ],
              as: 'projects',
            },
          },
          { $unwind: '$projects' },
          { $group: { _id: '$projects._id' } },
          { $project: { _id: 0, projectId: { $toString: '$_id' } } },
        ],
        { maxTimeMS: 500 },
      )
      .toArray()
      .catch((error: unknown) => this.throwProjectLookupError(error));

    return {
      userId: user.id,
      projectIds: projects.map(({ projectId }) => projectId),
    };
  }

  async getMember(
    projectId: string,
    targetUserId: string,
    authorization: string | undefined,
  ) {
    const caller = await this.getMyMembership(projectId, authorization);
    if (
      caller.role !== 'OWNER' &&
      !caller.permissions.includes(PROJECT_PERMISSION.MEMBER_LIST)
    ) {
      throw new ForbiddenException(
        'Bạn không có quyền tra cứu thông tin thành viên khác trong dự án',
      );
    }
    const target = await this.getActiveMembershipRecord(projectId, targetUserId);
    const resolved = await this.projectRoles.resolveMemberRole(
      projectId,
      target.role,
      target.projectRoleId,
    );
    return {
      userId: targetUserId,
      role: resolved.role,
      projectRoleId: resolved.projectRoleId,
      roleName: resolved.roleName,
      permissions: resolved.permissions,
    };
  }

  async listMembers(projectId: string, authorization: string | undefined) {
    await this.getMyMembership(projectId, authorization, false, true);

    const memberships = await this.connection.db
      .collection<RawProjectMembership>('project_members')
      .find(
        {
          projectId: this.idFilter(projectId),
          deletedAt: null,
          role: { $in: ['OWNER', 'MEMBER', 'VIEWER'] },
        },
        {
          projection: {
            userId: 1,
            role: 1,
            projectRoleId: 1,
            email: 1,
            displayName: 1,
            joinedAt: 1,
          },
          maxTimeMS: 500,
        },
      )
      .sort({ _id: 1 })
      .toArray()
      .catch((error: unknown) => this.throwProjectLookupError(error));

    const members = new Map<
      string,
      {
        userId: string;
        role: ProjectRole;
        projectRoleId: string | null;
        roleName: string;
        roleCode: string;
        permissions: string[];
        email?: string;
        displayName?: string;
        joinedAt?: Date;
      }
    >();

    for (const record of memberships) {
      if (
        typeof record.userId !== 'string' &&
        !(record.userId instanceof Types.ObjectId)
      ) {
        continue;
      }
      const id = String(record.userId);
      const key = Types.ObjectId.isValid(id) ? id.toLowerCase() : id;
      if (key && !members.has(key)) {
        const resolved = await this.projectRoles.resolveMemberRole(
          projectId,
          record.role as ProjectRole,
          record.projectRoleId,
        );
        members.set(key, {
          userId: key,
          role: resolved.role,
          projectRoleId: resolved.projectRoleId,
          roleName: resolved.roleName,
          roleCode: resolved.roleCode,
          permissions: resolved.permissions,
          ...(record.email ? { email: record.email } : {}),
          ...(record.displayName ? { displayName: record.displayName } : {}),
          ...(record.joinedAt ? { joinedAt: record.joinedAt } : {}),
        });
      }
    }

    return { members: [...members.values()] };
  }

  async updateMemberRole(
    projectId: string,
    targetUserId: string,
    authorization: string | undefined,
    dto: UpdateMemberRoleDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project, oid } = await this.projectRoles.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.MEMBER_ROLE_ASSIGN,
      { requireOpenProject: true },
    );

    const target = await this.memberModel
      .findOne({ projectId: oid, userId: targetUserId, deletedAt: null })
      .exec();
    if (!target) {
      throw new NotFoundException('Không tìm thấy thành viên trong dự án');
    }
    if (target.role === 'OWNER' || target.userId === project.ownerId) {
      throw new ConflictException(
        'Không thể hạ quyền trực tiếp của Owner, hãy dùng chức năng chuyển quyền Owner',
      );
    }

    const assignedRole = await this.projectRoles.resolveRoleForAssignment(
      oid,
      dto,
    );

    target.role = assignedRole.baseRole;
    target.projectRoleId = assignedRole._id;
    await target.save();
    return {
      ...target.toObject(),
      roleName: assignedRole.name,
      roleCode: assignedRole.code,
      permissions: assignedRole.permissions,
    };
  }

  async transferOwnership(
    projectId: string,
    authorization: string | undefined,
    dto: TransferOwnershipDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project, oid, ownerMember } = await this.requireOwnerAndOpenProject(
      projectId,
      user.id,
    );

    if (dto.newOwnerUserId === user.id) {
      throw new ConflictException('Bạn hiện đã là Owner của dự án này');
    }

    const newOwner = await this.memberModel
      .findOne({
        projectId: oid,
        userId: dto.newOwnerUserId,
        deletedAt: null,
      })
      .exec();
    if (!newOwner) {
      throw new NotFoundException(
        'Người nhận quyền phải là thành viên đang hoạt động trong dự án',
      );
    }

    const { ownerRole, memberRole } =
      await this.projectRoles.ensureDefaultRoles(oid);

    newOwner.role = 'OWNER';
    newOwner.projectRoleId = ownerRole._id;
    ownerMember.role = 'MEMBER';
    ownerMember.projectRoleId = memberRole._id;
    project.ownerId = newOwner.userId;

    await Promise.all([newOwner.save(), ownerMember.save(), project.save()]);

    return {
      projectId: project._id.toString(),
      previousOwnerId: user.id,
      newOwnerId: newOwner.userId,
    };
  }

  async leaveProject(projectId: string, authorization: string | undefined) {
    const user = await this.authClient.verifyBearerToken(authorization);
    if (!Types.ObjectId.isValid(projectId)) {
      throw new NotFoundException('Không tìm thấy dự án');
    }
    const oid = new Types.ObjectId(projectId);
    const membership = await this.memberModel
      .findOne({ projectId: oid, userId: user.id, deletedAt: null })
      .exec();
    if (!membership) {
      throw new ForbiddenException('Bạn không phải thành viên của dự án này');
    }
    if (membership.role === 'OWNER') {
      throw new ConflictException(
        'Owner không thể rời dự án trước khi chuyển quyền Owner cho thành viên khác',
      );
    }

    membership.deletedAt = new Date();
    await membership.save();

    const taskCheck = await this.inspectAssignedTasks(projectId, user.id);

    return {
      left: true,
      projectId,
      userId: user.id,
      ...taskCheck,
    };
  }

  async removeMember(
    projectId: string,
    targetUserId: string,
    authorization: string | undefined,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { project, oid } = await this.projectRoles.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.MEMBER_REMOVE,
      { requireOpenProject: true },
    );

    const target = await this.memberModel
      .findOne({ projectId: oid, userId: targetUserId, deletedAt: null })
      .exec();
    if (!target) {
      throw new NotFoundException('Không tìm thấy thành viên trong dự án');
    }
    if (
      target.role === 'OWNER' ||
      target.userId === project.ownerId ||
      targetUserId === user.id
    ) {
      throw new ConflictException('Không thể loại Owner hoặc chính mình ra khỏi dự án');
    }

    target.deletedAt = new Date();
    await target.save();

    const taskCheck = await this.inspectAssignedTasks(projectId, targetUserId);

    return {
      removed: true,
      projectId,
      removedUserId: targetUserId,
      ...taskCheck,
    };
  }

  private getProject(projectId: string) {
    return this.connection.db
      .collection<ProjectRecord>('projects')
      .findOne(
        { _id: this.idFilter(projectId), deletedAt: null },
        { projection: { status: 1 }, maxTimeMS: 500 },
      )
      .catch((error: unknown) => this.throwProjectLookupError(error));
  }

  private async getActiveMembershipRecord(projectId: string, userId: string) {
    const membership = await this.connection.db
      .collection<RawProjectMembership>('project_members')
      .findOne(
        {
          projectId: this.idFilter(projectId),
          userId: this.idFilter(userId),
          deletedAt: null,
        },
        { projection: { _id: 0, role: 1, projectRoleId: 1 }, maxTimeMS: 500 },
      )
      .catch((error: unknown) => this.throwProjectLookupError(error));

    const role = membership?.role;
    if (role !== 'OWNER' && role !== 'MEMBER' && role !== 'VIEWER') {
      throw new ForbiddenException('Bạn không phải thành viên của dự án này');
    }
    return {
      role: role as ProjectRole,
      projectRoleId: membership?.projectRoleId ?? null,
    };
  }

  private throwProjectLookupError(error: unknown): never {
    if (
      error instanceof mongo.MongoOperationTimeoutError ||
      (error instanceof mongo.MongoServerError &&
        [50, 262].includes(Number(error.code)))
    ) {
      throw new GatewayTimeoutException(
        'Truy vấn dữ liệu dự án quá thời gian quy định',
      );
    }
    throw new ServiceUnavailableException(
      'Không thể truy vấn dữ liệu dự án vào lúc này',
    );
  }

  private async inspectAssignedTasks(projectId: string, userId: string) {
    const result = await this.boardClient.getProjectTasks(projectId);
    if (!result.available) {
      return {
        taskHandlingStatus: 'PENDING' as const,
        affectedTaskIds: [] as string[],
        affectedTaskCount: 0,
      };
    }

    const affected = result.tasks.filter((task) => {
      const status =
        typeof task.status === 'string' ? task.status.toUpperCase() : '';
      if (status === 'DONE' || status === 'COMPLETED') {
        return false;
      }
      const assignees = new Set<string>([
        ...(Array.isArray(task.assigneeIds) ? task.assigneeIds : []),
        ...(typeof task.assigneeId === 'string' && task.assigneeId
          ? [task.assigneeId]
          : []),
      ]);
      return assignees.has(userId);
    });

    const affectedTaskIds = affected.map((t) => String(t._id));
    return {
      taskHandlingStatus:
        affectedTaskIds.length > 0
          ? ('REASSIGN_REQUIRED' as const)
          : ('CLEAR' as const),
      affectedTaskIds,
      affectedTaskCount: affectedTaskIds.length,
    };
  }

  private async requireOwnerAndOpenProject(projectId: string, userId: string) {
    if (!Types.ObjectId.isValid(projectId)) {
      throw new NotFoundException('Không tìm thấy dự án');
    }
    const oid = new Types.ObjectId(projectId);
    const project = await this.projectModel
      .findOne({ _id: oid, deletedAt: null })
      .exec();
    if (!project) {
      throw new NotFoundException('Không tìm thấy dự án');
    }
    const ownerMember = await this.memberModel
      .findOne({ projectId: oid, userId, deletedAt: null })
      .exec();
    if (!ownerMember || ownerMember.role !== 'OWNER') {
      throw new ForbiddenException(
        'Chỉ Owner của dự án mới được thực hiện hành động này',
      );
    }
    if (project.status === 'CLOSED') {
      throw new ConflictException(
        'Dự án đang đóng (chỉ đọc), không thể thay đổi thành viên hoặc phân quyền',
      );
    }
    return { project, oid, ownerMember };
  }

  private idFilter(value: string): { $in: (string | Types.ObjectId)[] } {
    return {
      $in: Types.ObjectId.isValid(value)
        ? [value, new Types.ObjectId(value)]
        : [value],
    };
  }
}
