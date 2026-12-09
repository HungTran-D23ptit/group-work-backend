import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../common/response-message.decorator';
import {
  CreateWorkspaceDto,
  UpdatePreferenceDto,
  UpdateWorkspaceDto,
} from '../dtos/workspace.dto';
import { WorkspacesService } from './workspaces.service';

@ApiTags('Workspaces & Preferences')
@ApiBearerAuth()
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Get('preferences/me')
  @ResponseMessage('Lấy tùy chọn cá nhân thành công')
  @ApiOperation({ summary: 'Truy xuất tùy chọn cá nhân của người dùng hiện tại' })
  getMyPreferences(@Headers('authorization') authorization: string | undefined) {
    return this.workspacesService.getMyPreferences(authorization);
  }

  @Put('preferences/me')
  @ResponseMessage('Cập nhật tùy chọn cá nhân thành công')
  @ApiOperation({ summary: 'Lưu tùy chọn cá nhân (theme, ngôn ngữ, chế độ xem mặc định)' })
  updateMyPreferences(
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: UpdatePreferenceDto,
  ) {
    return this.workspacesService.updateMyPreferences(authorization, dto);
  }

  @Get('home')
  @ResponseMessage('Lấy dữ liệu trang chủ thành công')
  @ApiOperation({
    summary: 'Trang chủ & Tìm kiếm tổng hợp workspace, dự án và thẻ tiến độ theo quyền',
  })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'keyword', required: false })
  getHomeOverview(
    @Headers('authorization') authorization: string | undefined,
    @Query('search') search?: string,
    @Query('keyword') keyword?: string,
  ): Promise<Record<string, unknown>> {
    return this.workspacesService.getHomeOverview(
      authorization,
      search ?? keyword,
    );
  }

  @Post()
  @ResponseMessage('Tạo workspace thành công')
  @ApiOperation({ summary: 'Tạo mới workspace' })
  createWorkspace(
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: CreateWorkspaceDto,
  ) {
    return this.workspacesService.createWorkspace(authorization, dto);
  }

  @Get()
  @ResponseMessage('Lấy danh sách workspace thành công')
  @ApiOperation({ summary: 'Danh sách & tìm kiếm workspace theo quyền' })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'keyword', required: false })
  listWorkspaces(
    @Headers('authorization') authorization: string | undefined,
    @Query('search') search?: string,
    @Query('keyword') keyword?: string,
  ) {
    return this.workspacesService.listWorkspaces(
      authorization,
      search ?? keyword,
    );
  }

  @Get(':workspaceId')
  @ResponseMessage('Lấy chi tiết workspace thành công')
  @ApiOperation({ summary: 'Xem chi tiết thông tin workspace' })
  getWorkspace(
    @Param('workspaceId') workspaceId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.workspacesService.getWorkspace(workspaceId, authorization);
  }

  @Patch(':workspaceId')
  @ResponseMessage('Cập nhật thông tin workspace thành công')
  @ApiOperation({ summary: 'Cập nhật thông tin workspace (chỉ Owner)' })
  updateWorkspace(
    @Param('workspaceId') workspaceId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: UpdateWorkspaceDto,
  ) {
    return this.workspacesService.updateWorkspace(
      workspaceId,
      authorization,
      dto,
    );
  }
}

