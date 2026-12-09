import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RoleEntity, RoleSchema } from './schemas/role.schema';
import { UserEntity, UserSchema } from '../user/schemas/user.schema';
import { PermissionEntity, PermissionSchema } from './schemas/permission.schema';
import { PermissionGroupEntity, PermissionGroupSchema } from './schemas/permission-group.schema';
import { PermissionTypeEntity, PermissionTypeSchema } from './schemas/permission-type.schema';
import { RoleService } from './services/role.service';
import { PermissionService } from './services/permission.service';
import { RbacSeederService } from './services/rbac-seeder.service';
import { RoleAdminController } from './controllers/role.admin.controller';
import { PermissionAdminController } from './controllers/permission.admin.controller';

@Module({
    imports: [
        MongooseModule.forFeature([
            { name: RoleEntity.name, schema: RoleSchema },
            { name: PermissionEntity.name, schema: PermissionSchema },
            { name: PermissionGroupEntity.name, schema: PermissionGroupSchema },
            { name: PermissionTypeEntity.name, schema: PermissionTypeSchema },
            { name: UserEntity.name, schema: UserSchema },
        ]),
    ],
    controllers: [RoleAdminController, PermissionAdminController],
    providers: [RoleService, PermissionService, RbacSeederService],
    exports: [RoleService, PermissionService, MongooseModule],
})
export class RoleModule {}

