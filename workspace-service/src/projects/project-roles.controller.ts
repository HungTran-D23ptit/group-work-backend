import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../common/response-message.decorator';
import {
  CreateProjectRoleDto,
  UpdateProjectRoleDto,
} from '../dtos/project-role.dto';
import { ProjectRolesService } from './project-roles.service';

@ApiTags('Project Roles & Permissions')
@ApiBearerAuth()
@Controller('projects')
export class ProjectRolesController {
  constructor(private readonly projectRolesService: ProjectRolesService) {}

  @Get('permissions/catalog')
  @ResponseMessage('Lấy danh mục quyền dự án thành công')
  @ApiOperation({
    summary: 'Lấy danh mục toàn bộ quyền dự án dùng chung cho toàn hệ thống',
  })
  getPermissionCatalog(
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.projectRolesService.getPermissionCatalog(authorization);
  }

  @Get(':projectId/roles')
  @ResponseMessage('Lấy danh sách vai trò của dự án thành công')
  @ApiOperation({
    summary: 'Lấy danh sách vai trò (mặc định & tùy chỉnh) của dự án',
  })
  listRoles(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
  ): Promise<Record<string, unknown>[]> {
    return this.projectRolesService.listRoles(projectId, authorization);
  }

  @Post(':projectId/roles')
  @ResponseMessage('Tạo vai trò dự án thành công')
  @ApiOperation({
    summary: 'Tạo vai trò tùy chỉnh cho dự án và gắn tập quyền từ danh mục chung',
  })
  createRole(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: CreateProjectRoleDto,
  ) {
    return this.projectRolesService.createRole(projectId, authorization, dto);
  }

  @Get(':projectId/roles/:roleId')
  @ResponseMessage('Lấy chi tiết vai trò dự án thành công')
  @ApiOperation({ summary: 'Xem chi tiết vai trò và danh sách quyền của vai trò trong dự án' })
  getRole(
    @Param('projectId') projectId: string,
    @Param('roleId') roleId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.projectRolesService.getRole(projectId, roleId, authorization);
  }

  @Put(':projectId/roles/:roleId')
  @ResponseMessage('Cập nhật vai trò dự án thành công')
  @ApiOperation({
    summary: 'Cập nhật tên, mô tả hoặc danh sách quyền của vai trò trong dự án',
  })
  updateRole(
    @Param('projectId') projectId: string,
    @Param('roleId') roleId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: UpdateProjectRoleDto,
  ) {
    return this.projectRolesService.updateRole(
      projectId,
      roleId,
      authorization,
      dto,
    );
  }

  @Delete(':projectId/roles/:roleId')
  @ResponseMessage('Xóa vai trò dự án thành công')
  @ApiOperation({ summary: 'Xóa vai trò tùy chỉnh trong dự án' })
  deleteRole(
    @Param('projectId') projectId: string,
    @Param('roleId') roleId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.projectRolesService.deleteRole(
      projectId,
      roleId,
      authorization,
    );
  }
}

