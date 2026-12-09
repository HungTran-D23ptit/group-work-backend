import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PermissionService } from '../services/permission.service';
import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import { MessageKey } from 'src/common/decorators/message.decorator';
import { PERMISSION } from '../constants/role.constants';

@ApiTags('Admin Permissions')
@ApiBearerAuth('accessToken')
@Controller('admin/permissions')
export class PermissionAdminController {
    constructor(private readonly permissionService: PermissionService) {}

    @Get()
    @RequirePermissions(PERMISSION.UPDATE_PERMISSION_FOR_ROLE, PERMISSION.LIST_ROLE)
    @MessageKey('Lấy danh sách quyền thành công')
    @ApiOperation({ summary: 'Lấy danh sách tất cả quyền nhóm theo chức năng' })
    async getPermissions() {
        return this.permissionService.getAllPermissions();
    }

    @Get('types')
    @RequirePermissions(PERMISSION.UPDATE_PERMISSION_FOR_ROLE, PERMISSION.LIST_ROLE)
    @MessageKey('Lấy danh sách loại quyền thành công')
    @ApiOperation({ summary: 'Lấy danh sách các loại quyền' })
    async getPermissionTypes() {
        return this.permissionService.getAllPermissionTypes();
    }
}

