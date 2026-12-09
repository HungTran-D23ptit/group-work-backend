import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ProjectPermissionGroupDocument,
  ProjectPermissionGroupEntity,
} from '../schemas/project-permission-group.schema';
import {
  ProjectPermissionDocument,
  ProjectPermissionEntity,
} from '../schemas/project-permission.schema';
import { PROJECT_PERMISSION_GROUPS } from './project-permissions.constants';

@Injectable()
export class ProjectPermissionSeederService implements OnModuleInit {
  private readonly logger = new Logger(ProjectPermissionSeederService.name);

  constructor(
    @InjectModel(ProjectPermissionGroupEntity.name)
    private readonly groupModel: Model<ProjectPermissionGroupDocument>,
    @InjectModel(ProjectPermissionEntity.name)
    private readonly permissionModel: Model<ProjectPermissionDocument>,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.seedCatalog();
      this.logger.log(
        'Project RBAC permission groups and permissions initialized',
      );
    } catch (error) {
      this.logger.error(
        'Failed to initialize project RBAC permissions',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async seedCatalog(): Promise<void> {
    for (const group of PROJECT_PERMISSION_GROUPS) {
      await this.groupModel
        .findOneAndUpdate(
          { code: group.code },
          {
            $set: {
              code: group.code,
              name: group.name,
              position: group.position,
            },
          },
          { upsert: true, new: true },
        )
        .exec();

      for (let i = 0; i < group.permissions.length; i += 1) {
        const perm = group.permissions[i];
        await this.permissionModel
          .findOneAndUpdate(
            { code: perm.code },
            {
              $set: {
                code: perm.code,
                name: perm.name,
                description: perm.description,
                groupCode: group.code,
                position: i + 1,
              },
            },
            { upsert: true, new: true },
          )
          .exec();
      }
    }
  }
}

