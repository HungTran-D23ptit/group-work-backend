import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PermissionEntity, PermissionDocument } from '../schemas/permission.schema';
import { PermissionGroupEntity, PermissionGroupDocument } from '../schemas/permission-group.schema';
import { PermissionTypeEntity, PermissionTypeDocument } from '../schemas/permission-type.schema';
import { RoleEntity, RoleDocument } from '../schemas/role.schema';
import { UserEntity, UserDocument } from 'src/modules/user/schemas/user.schema';
import { PERMISSION } from '../constants/role.constants';

@Injectable()
export class RbacSeederService implements OnModuleInit {
    private readonly logger = new Logger(RbacSeederService.name);

    constructor(
        @InjectModel(PermissionEntity.name)
        private readonly permissionModel: Model<PermissionDocument>,
        @InjectModel(PermissionGroupEntity.name)
        private readonly permissionGroupModel: Model<PermissionGroupDocument>,
        @InjectModel(PermissionTypeEntity.name)
        private readonly permissionTypeModel: Model<PermissionTypeDocument>,
        @InjectModel(RoleEntity.name)
        private readonly roleModel: Model<RoleDocument>,
        @InjectModel(UserEntity.name)
        private readonly userModel: Model<UserDocument>,
    ) {}

    async onModuleInit(): Promise<void> {
        try {
            await this.seedPermissionTypes();
            await this.seedPermissionGroups();
            await this.seedPermissions();
            await this.seedRoles();
            await this.migrateLegacyUsersToRbac();
            this.logger.log('RBAC permissions and roles initialized');
        } catch (error) {
            this.logger.error('Failed to initialize RBAC permissions and roles', error);
        }
    }

    private async seedPermissionTypes(): Promise<void> {
        const types = [
            { code: 'list', name: 'Xem danh sách', position: 1 },
            { code: 'read', name: 'Xem chi tiết', position: 2 },
            { code: 'create', name: 'Tạo mới', position: 3 },
            { code: 'update', name: 'Chỉnh sửa', position: 4 },
            { code: 'delete', name: 'Xoá', position: 5 },
            { code: 'assign', name: 'Phân quyền', position: 6 },
        ];

        for (const item of types) {
            await this.permissionTypeModel.findOneAndUpdate(
                { code: item.code },
                { $set: item },
                { upsert: true, new: true },
            );
        }

        await this.permissionTypeModel.deleteMany({
            code: { $nin: types.map((t) => t.code) },
        });
    }

    private async seedPermissionGroups(): Promise<void> {
        const groups = [
            { code: 'user-management', name: 'Quản lý người dùng', position: 1 },
            { code: 'role-management', name: 'Quản lý vai trò & phân quyền', position: 2 },
        ];

        for (const item of groups) {
            await this.permissionGroupModel.findOneAndUpdate(
                { code: item.code },
                { $set: item },
                { upsert: true, new: true },
            );
        }

        await this.permissionGroupModel.deleteMany({
            code: { $nin: groups.map((g) => g.code) },
        });
    }

    private async seedPermissions(): Promise<void> {
        const permissions = [
            {
                code: PERMISSION.SUPER_ADMIN,
                description: 'Quyền truy cập tất cả tính năng quản trị hệ thống',
                permission_group_code: null,
                permission_type_code: null,
            },

            { code: PERMISSION.LIST_USER, description: 'Xem danh sách người dùng', permission_group_code: 'user-management', permission_type_code: 'list' },
            { code: PERMISSION.READ_USER, description: 'Xem chi tiết người dùng', permission_group_code: 'user-management', permission_type_code: 'read' },
            { code: PERMISSION.CREATE_USER, description: 'Tạo mới người dùng', permission_group_code: 'user-management', permission_type_code: 'create' },
            { code: PERMISSION.UPDATE_USER, description: 'Chỉnh sửa người dùng & gán vai trò hệ thống', permission_group_code: 'user-management', permission_type_code: 'update' },
            { code: PERMISSION.DELETE_USER, description: 'Xoá người dùng', permission_group_code: 'user-management', permission_type_code: 'delete' },

            { code: PERMISSION.LIST_ROLE, description: 'Xem danh sách vai trò hệ thống', permission_group_code: 'role-management', permission_type_code: 'list' },
            { code: PERMISSION.READ_ROLE, description: 'Xem chi tiết vai trò hệ thống', permission_group_code: 'role-management', permission_type_code: 'read' },
            { code: PERMISSION.CREATE_ROLE, description: 'Tạo mới vai trò hệ thống', permission_group_code: 'role-management', permission_type_code: 'create' },
            { code: PERMISSION.UPDATE_ROLE, description: 'Chỉnh sửa thông tin vai trò hệ thống', permission_group_code: 'role-management', permission_type_code: 'update' },
            { code: PERMISSION.DELETE_ROLE, description: 'Xoá vai trò hệ thống', permission_group_code: 'role-management', permission_type_code: 'delete' },
            { code: PERMISSION.UPDATE_PERMISSION_FOR_ROLE, description: 'Cấu hình và gán quyền cho vai trò hệ thống', permission_group_code: 'role-management', permission_type_code: 'assign' },
        ];

        for (const item of permissions) {
            await this.permissionModel.findOneAndUpdate(
                { code: item.code },
                { $set: item },
                { upsert: true, new: true },
            );
        }

        const validCodes = permissions.map((p) => p.code);
        const obsoletePermissions = await this.permissionModel
            .find({ code: { $nin: validCodes } })
            .select('_id')
            .lean()
            .exec();

        if (obsoletePermissions.length > 0) {
            const obsoleteIds = obsoletePermissions.map((p) => p._id);
            await this.roleModel.updateMany(
                {},
                { $pull: { permission_ids: { $in: obsoleteIds } } },
            );
            await this.permissionModel.deleteMany({ _id: { $in: obsoleteIds } });
        }
    }

    private async seedRoles(): Promise<void> {
        const superAdminPerm = await this.permissionModel.findOne({ code: PERMISSION.SUPER_ADMIN }).lean().exec();

        await this.roleModel.findOneAndUpdate(
            { code: 'super-admin' },
            {
                $set: {
                    name: 'Super Admin',
                    code: 'super-admin',
                    description: 'Toàn quyền quản trị nền tảng PTIT Groupwork',
                    can_edit: false,
                    can_delete: false,
                    permission_ids: superAdminPerm ? [superAdminPerm._id] : [],
                },
            },
            { upsert: true, new: true },
        );

        const allNonSuperPerms = await this.permissionModel
            .find({ code: { $ne: PERMISSION.SUPER_ADMIN } })
            .lean()
            .exec();
        const allPermIds = allNonSuperPerms.map((p) => p._id);

        await this.roleModel.findOneAndUpdate(
            { code: 'admin' },
            {
                $set: {
                    name: 'Admin',
                    code: 'admin',
                    description: 'Quản trị viên hệ thống (quản lý tài khoản và vai trò hệ thống)',
                    can_edit: true,
                    can_delete: false,
                    permission_ids: allPermIds,
                },
            },
            { upsert: true, new: true },
        );

        await this.roleModel.findOneAndUpdate(
            { code: 'user' },
            {
                $set: {
                    name: 'Người dùng',
                    code: 'user',
                    description: 'Tài khoản người dùng tiêu chuẩn; quyền công việc được phân chi tiết theo từng dự án',
                    can_edit: true,
                    can_delete: false,
                    permission_ids: [],
                },
            },
            { upsert: true, new: true },
        );

        await this.roleModel.deleteMany({
            code: { $in: ['project-manager', 'member', 'viewer'] },
        });
    }

    private async migrateLegacyUsersToRbac(): Promise<void> {
        const superAdminRole = await this.roleModel.findOne({ code: 'super-admin' }).lean().exec();
        const defaultUserRole = await this.roleModel.findOne({ code: 'user' }).lean().exec();

        if (superAdminRole?._id) {
            await this.userModel.collection.updateMany(
                {
                    $or: [
                        { role: 'ADMIN' },
                        { email: 'admin@ptit.edu.vn' },
                    ],
                    $and: [
                        {
                            $or: [
                                { role_ids: { $exists: false } },
                                { role_ids: { $size: 0 } },
                            ],
                        },
                    ],
                },
                { $addToSet: { role_ids: superAdminRole._id } },
            );
        }

        if (defaultUserRole?._id) {
            await this.userModel.collection.updateMany(
                {
                    $or: [
                        { role_ids: { $exists: false } },
                        { role_ids: { $size: 0 } },
                    ],
                },
                { $addToSet: { role_ids: defaultUserRole._id } },
            );
        }

        await this.userModel.collection.updateMany(
            { role: { $exists: true } },
            { $unset: { role: '' } },
        );
    }
}

