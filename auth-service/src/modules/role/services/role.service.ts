import {
    Injectable,
    NotFoundException,
    ForbiddenException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { RoleEntity, RoleDocument } from '../schemas/role.schema';
import { PermissionEntity, PermissionDocument } from '../schemas/permission.schema';
import { CreateRoleDto, UpdateRoleDto, RoleQueryDto } from '../dtos/role.dto';
import { PERMISSION } from '../constants/role.constants';

@Injectable()
export class RoleService {
    constructor(
        @InjectModel(RoleEntity.name)
        private readonly roleModel: Model<RoleDocument>,
        @InjectModel(PermissionEntity.name)
        private readonly permissionModel: Model<PermissionDocument>,
    ) {}

    async findRoles(query: RoleQueryDto): Promise<{
        roles: any[];
        total: number;
        page: number;
        limit: number;
    }> {
        const page = Math.max(1, Number(query.page) || 1);
        const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
        const skip = (page - 1) * limit;

        const filter: Record<string, any> = {};
        if (query.keyword && query.keyword.trim()) {
            const regex = new RegExp(query.keyword.trim(), 'i');
            filter.$or = [{ name: regex }, { code: regex }, { description: regex }];
        }

        const [roles, total] = await Promise.all([
            this.roleModel
                .find(filter)
                .sort({ created_at: -1 })
                .skip(skip)
                .limit(limit)
                .lean()
                .exec(),
            this.roleModel.countDocuments(filter).exec(),
        ]);

        return {
            roles,
            total,
            page,
            limit,
        };
    }

    async getRoleById(id: string): Promise<any> {
        if (!Types.ObjectId.isValid(id)) {
            throw new NotFoundException('Vai trò không tồn tại');
        }
        const role = await this.roleModel.findById(id).lean().exec();
        if (!role) {
            throw new NotFoundException('Vai trò không tồn tại');
        }
        return role;
    }

    async createRole(dto: CreateRoleDto): Promise<any> {
        const payload = {
            name: dto.name.trim(),
            code: dto.code ? dto.code.trim().toLowerCase() : null,
            description: dto.description ? dto.description.trim() : '',
            can_edit: dto.can_edit !== undefined ? dto.can_edit : true,
            can_delete: dto.can_delete !== undefined ? dto.can_delete : true,
            permission_ids: (dto.permission_ids || [])
                .filter((pid) => Types.ObjectId.isValid(pid))
                .map((pid) => new Types.ObjectId(pid)),
        };

        const created = await this.roleModel.create(payload);
        return created.toObject();
    }

    async updateRole(id: string, dto: UpdateRoleDto): Promise<any> {
        if (!Types.ObjectId.isValid(id)) {
            throw new NotFoundException('Vai trò không tồn tại');
        }

        const role = await this.roleModel.findById(id).exec();
        if (!role) {
            throw new NotFoundException('Vai trò không tồn tại');
        }

        if (role.code === PERMISSION.SUPER_ADMIN) {
            delete dto.can_edit;
            delete dto.can_delete;
        }

        if (dto.name !== undefined) role.name = dto.name.trim();
        if (dto.code !== undefined) role.code = dto.code ? dto.code.trim().toLowerCase() : null;
        if (dto.description !== undefined) role.description = dto.description.trim();
        if (dto.can_edit !== undefined && role.code !== PERMISSION.SUPER_ADMIN) {
            role.can_edit = dto.can_edit;
        }
        if (dto.can_delete !== undefined && role.code !== PERMISSION.SUPER_ADMIN) {
            role.can_delete = dto.can_delete;
        }
        if (dto.permission_ids !== undefined) {
            role.permission_ids = dto.permission_ids
                .filter((pid) => Types.ObjectId.isValid(pid))
                .map((pid) => new Types.ObjectId(pid));
        }

        await role.save();
        return role.toObject();
    }

    async deleteRole(id: string): Promise<any> {
        if (!Types.ObjectId.isValid(id)) {
            throw new NotFoundException('Vai trò không tồn tại');
        }

        const role = await this.roleModel.findById(id).exec();
        if (!role) {
            throw new NotFoundException('Vai trò không tồn tại');
        }

        if (role.code === PERMISSION.SUPER_ADMIN || role.can_delete === false) {
            throw new ForbiddenException('Không thể xóa vai trò này');
        }

        await this.roleModel.findByIdAndDelete(id).exec();
        return role.toObject();
    }

    async getPermissionsByRoleIds(roleIds: (string | Types.ObjectId)[]): Promise<string[]> {
        if (!roleIds || roleIds.length === 0) {
            return [];
        }

        const roles = await this.roleModel
            .find({ _id: { $in: roleIds } })
            .lean()
            .exec();

        const permissionIdSet = new Set<string>();
        for (const r of roles) {
            if (r.code === PERMISSION.SUPER_ADMIN) {
                return [PERMISSION.SUPER_ADMIN];
            }
            for (const pid of r.permission_ids || []) {
                permissionIdSet.add(pid.toString());
            }
        }

        if (permissionIdSet.size === 0) {
            return [];
        }

        const permissions = await this.permissionModel
            .find({ _id: { $in: Array.from(permissionIdSet).map((id) => new Types.ObjectId(id)) } })
            .lean()
            .exec();

        return permissions.map((p) => p.code);
    }

    async findRoleByCode(code: string): Promise<any> {
        return this.roleModel.findOne({ code }).lean().exec();
    }

    async getPermissionsByRoleCode(code: string): Promise<string[]> {
        const role = await this.roleModel.findOne({ code }).lean().exec();
        if (!role) {
            return [];
        }
        if (role.code === PERMISSION.SUPER_ADMIN) {
            return [PERMISSION.SUPER_ADMIN];
        }
        const permIds = (role.permission_ids || []).map((id: any) => new Types.ObjectId(id.toString()));
        if (permIds.length === 0) {
            return [];
        }
        const permissions = await this.permissionModel
            .find({ _id: { $in: permIds } })
            .lean()
            .exec();
        return permissions.map((p) => p.code);
    }
}

