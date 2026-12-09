import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthClientService } from '../common/auth-client.service';
import {
  CreateProjectRoleDto,
  UpdateProjectRoleDto,
} from '../dtos/project-role.dto';
import {
  ProjectMemberDocument,
  ProjectMemberEntity,
  ProjectRole,
} from '../schemas/project-member.schema';
import {
  ProjectPermissionGroupDocument,
  ProjectPermissionGroupEntity,
} from '../schemas/project-permission-group.schema';
import {
  ProjectPermissionDocument,
  ProjectPermissionEntity,
} from '../schemas/project-permission.schema';
import {
  ProjectRoleDocument,
  ProjectRoleEntity,
} from '../schemas/project-role.schema';
import { ProjectDocument, ProjectEntity } from '../schemas/project.schema';
import {
  ALL_PROJECT_PERMISSIONS,
  DEFAULT_MEMBER_PERMISSIONS,
  DEFAULT_OWNER_PERMISSIONS,
  DEFAULT_VIEWER_PERMISSIONS,
  getDefaultPermissionsForBaseRole,
  PROJECT_PERMISSION,
  PROJECT_PERMISSION_GROUPS,
  ProjectPermissionCode,
  VALID_PROJECT_PERMISSION_SET,
} from './project-permissions.constants';

export interface ResolvedMemberRole {
  role: ProjectRole;
  projectRoleId: string | null;
  roleName: string;
  roleCode: string;
  permissions: string[];
}

@Injectable()
export class ProjectRolesService implements OnModuleInit {
  constructor(
    @InjectModel(ProjectRoleEntity.name)
    private readonly roleModel: Model<ProjectRoleDocument>,
    @InjectModel(ProjectMemberEntity.name)
    private readonly memberModel: Model<ProjectMemberDocument>,
    @InjectModel(ProjectEntity.name)
    private readonly projectModel: Model<ProjectDocument>,
    @InjectModel(ProjectPermissionGroupEntity.name)
    private readonly permissionGroupModel: Model<ProjectPermissionGroupDocument>,
    @InjectModel(ProjectPermissionEntity.name)
    private readonly permissionModel: Model<ProjectPermissionDocument>,
    private readonly authClient: AuthClientService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await Promise.all([
        this.roleModel
          .updateMany(
            { code: 'owner', name: 'Chủ dự án (Owner)' },
            { $set: { name: 'Chủ dự án' } },
          )
          .exec(),
        this.roleModel
          .updateMany(
            { code: 'member', name: 'Thành viên (Member)' },
            { $set: { name: 'Thành viên' } },
          )
          .exec(),
        this.roleModel
          .updateMany(
            { code: 'viewer', name: 'Người xem (Viewer)' },
            { $set: { name: 'Người xem' } },
          )
          .exec(),
      ]);
    } catch {
      return;
    }
  }

  async getPermissionCatalog(authorization: string | undefined) {
    await this.authClient.verifyBearerToken(authorization);
    const [groups, perms] = await Promise.all([
      this.permissionGroupModel.find().sort({ position: 1 }).lean().exec(),
      this.permissionModel.find().sort({ position: 1 }).lean().exec(),
    ]);

    if (groups.length === 0 || perms.length === 0) {
      return {
        groups: PROJECT_PERMISSION_GROUPS,
        allPermissions: ALL_PROJECT_PERMISSIONS,
      };
    }

    const permsByGroup = new Map<
      string,
      Array<{ code: string; name: string; description: string }>
    >();
    for (const perm of perms) {
      const list = permsByGroup.get(perm.groupCode) || [];
      list.push({
        code: perm.code,
        name: perm.name,
        description: perm.description,
      });
      permsByGroup.set(perm.groupCode, list);
    }

    return {
      groups: groups.map((group) => ({
        code: group.code,
        name: group.name,
        position: group.position,
        permissions: permsByGroup.get(group.code) || [],
      })),
      allPermissions: perms.map((p) => p.code),
    };
  }

  async ensureDefaultRoles(projectId: Types.ObjectId) {
    const defaults: Array<{
      code: string;
      name: string;
      description: string;
      baseRole: ProjectRole;
      permissions: string[];
      isSystem: boolean;
      isProtected: boolean;
    }> = [
      {
        code: 'owner',
        name: 'Chủ dự án',
        description: 'Toàn quyền quản lý dự án, vai trò, thành viên và phê duyệt',
        baseRole: 'OWNER',
        permissions: [...DEFAULT_OWNER_PERMISSIONS],
        isSystem: true,
        isProtected: true,
      },
      {
        code: 'member',
        name: 'Thành viên',
        description: 'Thực hiện công việc, nộp minh chứng và kết quả công việc',
        baseRole: 'MEMBER',
        permissions: [...DEFAULT_MEMBER_PERMISSIONS],
        isSystem: true,
        isProtected: false,
      },
      {
        code: 'viewer',
        name: 'Người xem',
        description: 'Chỉ xem thông tin dự án, công việc, tài liệu và báo cáo',
        baseRole: 'VIEWER',
        permissions: [...DEFAULT_VIEWER_PERMISSIONS],
        isSystem: true,
        isProtected: false,
      },
    ];

    const legacyNames: Record<string, string> = {
      owner: 'Chủ dự án (Owner)',
      member: 'Thành viên (Member)',
      viewer: 'Người xem (Viewer)',
    };

    const results = await Promise.all(
      defaults.map(async (item) => {
        const doc = await this.roleModel
          .findOneAndUpdate(
            { projectId, code: item.code },
            {
              $setOnInsert: {
                projectId,
                ...item,
                deletedAt: null,
              },
            },
            { upsert: true, new: true },
          )
          .lean()
          .exec();

        if (doc && doc.name === legacyNames[item.code]) {
          const updated = await this.roleModel
            .findByIdAndUpdate(
              doc._id,
              { $set: { name: item.name } },
              { new: true },
            )
            .lean()
            .exec();
          return updated || doc;
        }
        return doc;
      }),
    );

    return {
      ownerRole: results[0],
      memberRole: results[1],
      viewerRole: results[2],
    };
  }

  async resolveRoleForAssignment(
    projectId: Types.ObjectId,
    input: { projectRoleId?: string; role?: 'MEMBER' | 'VIEWER' },
  ) {
    const defaults = await this.ensureDefaultRoles(projectId);

    if (input.projectRoleId) {
      if (!Types.ObjectId.isValid(input.projectRoleId)) {
        throw new BadRequestException('Mã vai trò dự án không hợp lệ');
      }
      const roleDoc = await this.roleModel
        .findOne({
          _id: new Types.ObjectId(input.projectRoleId),
          projectId,
          deletedAt: null,
        })
        .lean()
        .exec();
      if (!roleDoc) {
        throw new NotFoundException('Không tìm thấy vai trò trong dự án này');
      }
      if (roleDoc.isProtected || roleDoc.baseRole === 'OWNER') {
        throw new ConflictException(
          'Không thể gán trực tiếp vai trò Owner, hãy dùng chức năng chuyển quyền Owner',
        );
      }
      return roleDoc;
    }

    const targetRole = input.role || 'MEMBER';
    return targetRole === 'VIEWER' ? defaults.viewerRole : defaults.memberRole;
  }

  async resolveMemberRole(
    projectId: string | Types.ObjectId,
    baseRole: ProjectRole,
    projectRoleId?: Types.ObjectId | string | null,
  ): Promise<ResolvedMemberRole> {
    const oid =
      projectId instanceof Types.ObjectId
        ? projectId
        : Types.ObjectId.isValid(projectId)
          ? new Types.ObjectId(projectId)
          : null;

    if (baseRole === 'OWNER') {
      const ownerDoc = oid
        ? await this.roleModel
            .findOne({ projectId: oid, code: 'owner', deletedAt: null })
            .lean()
            .exec()
        : null;
      return {
        role: 'OWNER',
        projectRoleId: ownerDoc?._id ? ownerDoc._id.toString() : null,
        roleName: ownerDoc?.name || 'Chủ dự án',
        roleCode: 'owner',
        permissions: [...DEFAULT_OWNER_PERMISSIONS],
      };
    }

    if (oid && projectRoleId && Types.ObjectId.isValid(String(projectRoleId))) {
      const customDoc = await this.roleModel
        .findOne({
          _id: new Types.ObjectId(String(projectRoleId)),
          projectId: oid,
          deletedAt: null,
        })
        .lean()
        .exec();
      if (customDoc) {
        return {
          role: customDoc.baseRole,
          projectRoleId: customDoc._id.toString(),
          roleName: customDoc.name,
          roleCode: customDoc.code,
          permissions: Array.isArray(customDoc.permissions)
            ? customDoc.permissions
            : [],
        };
      }
    }

    if (oid) {
      const defaultCode = baseRole === 'VIEWER' ? 'viewer' : 'member';
      const systemDoc = await this.roleModel
        .findOne({ projectId: oid, code: defaultCode, deletedAt: null })
        .lean()
        .exec();
      if (systemDoc) {
        return {
          role: systemDoc.baseRole,
          projectRoleId: systemDoc._id.toString(),
          roleName: systemDoc.name,
          roleCode: systemDoc.code,
          permissions: Array.isArray(systemDoc.permissions)
            ? systemDoc.permissions
            : [],
        };
      }
    }

    return {
      role: baseRole,
      projectRoleId: null,
      roleName: baseRole === 'VIEWER' ? 'Người xem' : 'Thành viên',
      roleCode: baseRole.toLowerCase(),
      permissions: getDefaultPermissionsForBaseRole(baseRole),
    };
  }

  async requireProjectPermission(
    projectId: string,
    userId: string,
    permission: ProjectPermissionCode,
    options?: { requireOpenProject?: boolean },
  ) {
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

    const membership = await this.memberModel
      .findOne({ projectId: oid, userId, deletedAt: null })
      .exec();
    if (!membership) {
      throw new ForbiddenException('Bạn không phải thành viên của dự án này');
    }

    const resolved = await this.resolveMemberRole(
      oid,
      membership.role,
      membership.projectRoleId,
    );

    if (
      resolved.role !== 'OWNER' &&
      !resolved.permissions.includes(permission)
    ) {
      throw new ForbiddenException(
        'Bạn không có quyền thực hiện chức năng này trong dự án',
      );
    }

    if (options?.requireOpenProject && project.status === 'CLOSED') {
      throw new ConflictException(
        'Dự án đang ở trạng thái chỉ đọc, vui lòng mở lại trước khi chỉnh sửa',
      );
    }

    return { project, oid, membership, resolved };
  }

  async listRoles(
    projectId: string,
    authorization: string | undefined,
  ): Promise<Record<string, unknown>[]> {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { oid } = await this.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_READ,
    );
    await this.ensureDefaultRoles(oid);

    const [roles, members] = await Promise.all([
      this.roleModel
        .find({ projectId: oid, deletedAt: null })
        .sort({ isProtected: -1, isSystem: -1, createdAt: 1 })
        .lean()
        .exec(),
      this.memberModel
        .find({ projectId: oid, deletedAt: null })
        .select('role projectRoleId')
        .lean()
        .exec(),
    ]);

    return roles.map((roleDoc) => {
      const rid = roleDoc._id.toString();
      const memberCount = members.filter((m) => {
        if (m.projectRoleId) return m.projectRoleId.toString() === rid;
        return roleDoc.isSystem && m.role === roleDoc.baseRole;
      }).length;
      return {
        ...roleDoc,
        memberCount,
      };
    });
  }

  async getRole(
    projectId: string,
    roleId: string,
    authorization: string | undefined,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { oid } = await this.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_READ,
    );
    if (!Types.ObjectId.isValid(roleId)) {
      throw new NotFoundException('Không tìm thấy vai trò dự án');
    }
    const roleDoc = await this.roleModel
      .findOne({ _id: new Types.ObjectId(roleId), projectId: oid, deletedAt: null })
      .lean()
      .exec();
    if (!roleDoc) {
      throw new NotFoundException('Không tìm thấy vai trò dự án');
    }
    return roleDoc;
  }

  async createRole(
    projectId: string,
    authorization: string | undefined,
    dto: CreateProjectRoleDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { oid } = await this.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_ROLE_MANAGE,
      { requireOpenProject: true },
    );

    await this.ensureDefaultRoles(oid);
    const permissions = await this.validatePermissions(dto.permissions);
    const code = this.normalizeCode(dto.code || dto.name);

    const existing = await this.roleModel
      .findOne({ projectId: oid, code, deletedAt: null })
      .lean()
      .exec();
    if (existing) {
      throw new ConflictException(`Mã vai trò "${code}" đã tồn tại trong dự án này`);
    }

    const baseRole: 'MEMBER' | 'VIEWER' = this.hasWritePermission(permissions)
      ? 'MEMBER'
      : 'VIEWER';

    const created = await this.roleModel.create({
      projectId: oid,
      name: dto.name.trim(),
      code,
      description: dto.description?.trim() || '',
      baseRole,
      permissions,
      isSystem: false,
      isProtected: false,
      deletedAt: null,
    });

    return created.toObject();
  }

  async updateRole(
    projectId: string,
    roleId: string,
    authorization: string | undefined,
    dto: UpdateProjectRoleDto,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { oid } = await this.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_ROLE_MANAGE,
      { requireOpenProject: true },
    );

    if (!Types.ObjectId.isValid(roleId)) {
      throw new NotFoundException('Không tìm thấy vai trò dự án');
    }
    const roleDoc = await this.roleModel
      .findOne({ _id: new Types.ObjectId(roleId), projectId: oid, deletedAt: null })
      .exec();
    if (!roleDoc) {
      throw new NotFoundException('Không tìm thấy vai trò dự án');
    }
    if (roleDoc.isProtected) {
      throw new ConflictException(
        'Không thể chỉnh sửa vai trò Chủ dự án mặc định',
      );
    }

    if (dto.name !== undefined) {
      roleDoc.name = dto.name.trim();
    }
    if (dto.description !== undefined) {
      roleDoc.description = dto.description.trim();
    }
    if (dto.permissions !== undefined) {
      roleDoc.permissions = await this.validatePermissions(dto.permissions);
      if (!roleDoc.isSystem) {
        const derivedBaseRole: 'MEMBER' | 'VIEWER' = this.hasWritePermission(
          roleDoc.permissions,
        )
          ? 'MEMBER'
          : 'VIEWER';
        if (roleDoc.baseRole !== derivedBaseRole) {
          roleDoc.baseRole = derivedBaseRole;
          await this.memberModel
            .updateMany(
              { projectId: oid, projectRoleId: roleDoc._id, deletedAt: null },
              { $set: { role: derivedBaseRole } },
            )
            .exec();
        }
      }
    }

    await roleDoc.save();
    return roleDoc.toObject();
  }

  async deleteRole(
    projectId: string,
    roleId: string,
    authorization: string | undefined,
  ) {
    const user = await this.authClient.verifyBearerToken(authorization);
    const { oid } = await this.requireProjectPermission(
      projectId,
      user.id,
      PROJECT_PERMISSION.PROJECT_ROLE_MANAGE,
      { requireOpenProject: true },
    );

    if (!Types.ObjectId.isValid(roleId)) {
      throw new NotFoundException('Không tìm thấy vai trò dự án');
    }
    const roleDoc = await this.roleModel
      .findOne({ _id: new Types.ObjectId(roleId), projectId: oid, deletedAt: null })
      .exec();
    if (!roleDoc) {
      throw new NotFoundException('Không tìm thấy vai trò dự án');
    }
    if (roleDoc.isSystem || roleDoc.isProtected) {
      throw new ConflictException('Không thể xóa vai trò mặc định của hệ thống');
    }

    const assignedCount = await this.memberModel
      .countDocuments({
        projectId: oid,
        projectRoleId: roleDoc._id,
        deletedAt: null,
      })
      .exec();
    if (assignedCount > 0) {
      throw new ConflictException(
        `Vai trò đang được gán cho ${assignedCount} thành viên, vui lòng chuyển vai trò cho họ trước khi xóa`,
      );
    }

    roleDoc.deletedAt = new Date();
    roleDoc.code = `${roleDoc.code}-deleted-${Date.now()}`;
    await roleDoc.save();
    return { deleted: true, roleId };
  }

  private async validatePermissions(permissions: string[]): Promise<string[]> {
    const unique = [...new Set(permissions)];
    const dbPerms = await this.permissionModel
      .find({}, { code: 1, _id: 0 })
      .lean()
      .exec();
    const validSet =
      dbPerms.length > 0
        ? new Set(dbPerms.map((p) => p.code))
        : VALID_PROJECT_PERMISSION_SET;
    const invalid = unique.filter((code) => !validSet.has(code));
    if (invalid.length > 0) {
      throw new BadRequestException(
        `Mã quyền dự án không hợp lệ: ${invalid.join(', ')}`,
      );
    }
    if (!unique.includes(PROJECT_PERMISSION.PROJECT_READ)) {
      unique.unshift(PROJECT_PERMISSION.PROJECT_READ);
    }
    return unique;
  }

  private hasWritePermission(permissions: string[]): boolean {
    const readOnly = new Set<string>([
      PROJECT_PERMISSION.PROJECT_READ,
      PROJECT_PERMISSION.MEMBER_LIST,
      PROJECT_PERMISSION.TASK_READ,
      PROJECT_PERMISSION.DOCUMENT_READ,
      PROJECT_PERMISSION.ACTIVITY_READ,
      PROJECT_PERMISSION.ANALYTICS_READ,
      PROJECT_PERMISSION.REPORT_READ,
      PROJECT_PERMISSION.REPORT_READ_MEMBER,
    ]);
    return permissions.some((p) => !readOnly.has(p));
  }

  private normalizeCode(raw: string): string {
    const cleaned = raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || `role-${Date.now()}`;
  }
}

