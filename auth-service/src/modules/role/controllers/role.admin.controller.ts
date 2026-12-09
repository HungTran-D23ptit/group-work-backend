import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Body,
    Param,
    Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { RoleService } from '../services/role.service';
import { CreateRoleDto, UpdateRoleDto, RoleQueryDto } from '../dtos/role.dto';
import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import { MessageKey } from 'src/common/decorators/message.decorator';
import { PERMISSION } from '../constants/role.constants';

@ApiTags('Admin Roles')
@ApiBearerAuth('accessToken')
@Controller('admin/roles')
export class RoleAdminController {
    constructor(private readonly roleService: RoleService) {}

    @Get()
    @RequirePermissions(PERMISSION.LIST_ROLE)
    @MessageKey('Lấy danh sách vai trò thành công')
    @ApiOperation({ summary: 'Xem danh sách vai trò với tìm kiếm & phân trang' })
    async getRoles(@Query() query: RoleQueryDto) {
        return this.roleService.findRoles(query);
    }

    @Post()
    @RequirePermissions(PERMISSION.CREATE_ROLE)
    @MessageKey('Tạo vai trò thành công')
    @ApiOperation({ summary: 'Tạo mới vai trò' })
    async createRole(@Body() dto: CreateRoleDto) {
        return this.roleService.createRole(dto);
    }

    @Get(':id')
    @RequirePermissions(PERMISSION.READ_ROLE, PERMISSION.UPDATE_PERMISSION_FOR_ROLE)
    @MessageKey('Lấy chi tiết vai trò thành công')
    @ApiOperation({ summary: 'Xem chi tiết vai trò' })
    async getRoleById(@Param('id') id: string) {
        return this.roleService.getRoleById(id);
    }

    @Put(':id')
    @RequirePermissions(PERMISSION.UPDATE_ROLE, PERMISSION.UPDATE_PERMISSION_FOR_ROLE)
    @MessageKey('Cập nhật vai trò thành công')
    @ApiOperation({ summary: 'Cập nhật vai trò hoặc phân quyền cho vai trò' })
    async updateRole(@Param('id') id: string, @Body() dto: UpdateRoleDto) {
        return this.roleService.updateRole(id, dto);
    }

    @Delete(':id')
    @RequirePermissions(PERMISSION.DELETE_ROLE)
    @MessageKey('Xóa vai trò thành công')
    @ApiOperation({ summary: 'Xóa vai trò' })
    async deleteRole(@Param('id') id: string) {
        return this.roleService.deleteRole(id);
    }
}

