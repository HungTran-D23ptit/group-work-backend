import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiParam, ApiResponse } from '@nestjs/swagger';

import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import { MessageKey } from 'src/common/decorators/message.decorator';
import {
    SwaggerGenericResponse,
    SwaggerPaginatedResponse,
    SwaggerResponse,
} from 'src/common/dtos/api-response.dto';

import { UserAdminService } from '../services/user.admin.service';
import { UserListDto } from '../dtos/user-list.dto';
import { UserAdminCreateDto, UserAdminUpdateDto } from '../dtos/user.admin.dto';
import { UserResponseDto } from '../dtos/user.response.dto';
import { PaginatedResult } from 'src/common/interfaces/query-builder.interface';
import { PERMISSION } from 'src/modules/role/constants/role.constants';

@ApiTags('user.admin')
@Controller({ version: '1', path: '/admin/user' })
export class UserAdminController {
    constructor(private readonly userAdminService: UserAdminService) {}

    @RequirePermissions(PERMISSION.LIST_USER)
    @Get()
    @MessageKey('user.success.list', UserResponseDto)
    @ApiOperation({
        summary: 'Lấy danh sách người dùng có tìm kiếm và phân trang',
    })
    @ApiResponse({
        description: 'Danh sách người dùng',
        type: SwaggerPaginatedResponse(UserResponseDto),
    })
    async listUsers(@Query() listDto: UserListDto): Promise<PaginatedResult<UserResponseDto>> {
        return this.userAdminService.listUsers(listDto);
    }

    @RequirePermissions(PERMISSION.CREATE_USER)
    @Post()
    @MessageKey('user.success.create', UserResponseDto)
    @ApiOperation({
        summary: 'Tạo người dùng mới và gán vai trò RBAC',
    })
    @ApiResponse({
        description: 'Tạo người dùng thành công',
        type: SwaggerResponse(UserResponseDto),
    })
    async createUser(@Body() dto: UserAdminCreateDto): Promise<UserResponseDto> {
        return this.userAdminService.createUser(dto);
    }

    @RequirePermissions(PERMISSION.UPDATE_USER)
    @Put(':id')
    @MessageKey('user.success.update', UserResponseDto)
    @ApiOperation({
        summary: 'Cập nhật thông tin và gán vai trò cho người dùng',
    })
    @ApiParam({
        name: 'id',
        description: 'ID người dùng',
        type: 'string',
    })
    @ApiResponse({
        description: 'Cập nhật người dùng thành công',
        type: SwaggerResponse(UserResponseDto),
    })
    async updateUser(
        @Param('id') id: string,
        @Body() dto: UserAdminUpdateDto,
    ): Promise<UserResponseDto> {
        return this.userAdminService.updateUser(id, dto);
    }

    @RequirePermissions(PERMISSION.DELETE_USER)
    @Delete(':id')
    @MessageKey('user.success.delete')
    @ApiOperation({
        summary: 'Xóa người dùng',
    })
    @ApiParam({
        name: 'id',
        description: 'ID người dùng cần xóa',
        type: 'string',
    })
    @ApiResponse({
        description: 'Xóa người dùng thành công',
        type: SwaggerGenericResponse,
    })
    async deleteUser(@Param('id') id: string): Promise<void> {
        return this.userAdminService.deleteUser(id);
    }
}
