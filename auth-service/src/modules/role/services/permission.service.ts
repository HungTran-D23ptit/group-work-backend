import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PermissionEntity, PermissionDocument } from '../schemas/permission.schema';
import { PermissionGroupEntity, PermissionGroupDocument } from '../schemas/permission-group.schema';
import { PermissionTypeEntity, PermissionTypeDocument } from '../schemas/permission-type.schema';

@Injectable()
export class PermissionService {
    constructor(
        @InjectModel(PermissionEntity.name)
        private readonly permissionModel: Model<PermissionDocument>,
        @InjectModel(PermissionGroupEntity.name)
        private readonly permissionGroupModel: Model<PermissionGroupDocument>,
        @InjectModel(PermissionTypeEntity.name)
        private readonly permissionTypeModel: Model<PermissionTypeDocument>,
    ) {}

    async getAllPermissions(): Promise<any[]> {
        return this.permissionGroupModel
            .find()
            .populate('permissions')
            .sort({ position: 1 })
            .lean()
            .exec();
    }

    async getAllPermissionTypes(): Promise<any[]> {
        return this.permissionTypeModel
            .find()
            .sort({ position: 1 })
            .lean()
            .exec();
    }

    async getPermissionsByCodes(codes: string[]): Promise<any[]> {
        return this.permissionModel.find({ code: { $in: codes } }).lean().exec();
    }
}

