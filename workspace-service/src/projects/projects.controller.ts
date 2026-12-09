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
  CreateProjectDto,
  UpdateProjectDto,
  UpdateProjectPoliciesDto,
} from '../dtos/project.dto';
import { ProjectsService } from './projects.service';

@ApiTags('Projects & Policies')
@ApiBearerAuth()
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  @ResponseMessage('Tạo dự án thành công')
  @ApiOperation({
    summary: 'Tạo dự án mới và khởi tạo board mặc định liên service (trạng thái READY/PENDING)',
  })
  createProject(
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: CreateProjectDto,
  ) {
    return this.projectsService.createProject(authorization, dto);
  }

  @Get()
  @ResponseMessage('Lấy danh sách dự án thành công')
  @ApiOperation({ summary: 'Danh sách & tìm kiếm dự án theo quyền thành viên' })
  @ApiQuery({ name: 'workspaceId', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'keyword', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ['ACTIVE', 'CLOSED'] })
  listProjects(
    @Headers('authorization') authorization: string | undefined,
    @Query('workspaceId') workspaceId?: string,
    @Query('search') search?: string,
    @Query('keyword') keyword?: string,
    @Query('status') status?: string,
  ): Promise<Record<string, unknown>[]> {
    return this.projectsService.listProjects(authorization, {
      workspaceId,
      keyword: search ?? keyword,
      status,
    });
  }

  @Get(':projectId')
  @ResponseMessage('Lấy chi tiết dự án thành công')
  @ApiOperation({ summary: 'Xem chi tiết dự án và cài đặt' })
  getProject(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.projectsService.getProject(projectId, authorization);
  }

  @Patch(':projectId')
  @ResponseMessage('Cập nhật thông tin dự án thành công')
  @ApiOperation({ summary: 'Cập nhật thông tin và cài đặt dự án (chỉ Owner)' })
  updateProject(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.updateProject(projectId, authorization, dto);
  }

  @Post(':projectId/close')
  @ResponseMessage('Đóng dự án thành công')
  @ApiOperation({ summary: 'Đóng dự án sang chế độ chỉ đọc (chỉ Owner)' })
  closeProject(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.projectsService.closeProject(projectId, authorization);
  }

  @Post(':projectId/reopen')
  @ResponseMessage('Mở lại dự án thành công')
  @ApiOperation({ summary: 'Mở lại dự án đã đóng (chỉ Owner)' })
  reopenProject(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.projectsService.reopenProject(projectId, authorization);
  }

  @Get(':projectId/policies/evidence')
  @ResponseMessage('Lấy cấu hình chính sách duyệt task và minh chứng thành công')
  @ApiOperation({
    summary: 'Lấy cấu hình chính sách duyệt task và yêu cầu minh chứng của dự án',
  })
  getEvidencePolicy(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return this.projectsService.getEvidencePolicy(projectId, authorization);
  }

  @Put(':projectId/policies/evidence')
  @ResponseMessage('Cập nhật chính sách duyệt task và minh chứng thành công')
  @ApiOperation({
    summary: 'Lưu cấu hình chính sách duyệt task và yêu cầu minh chứng (chỉ Owner)',
  })
  updateEvidencePolicy(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: UpdateProjectPoliciesDto,
  ) {
    return this.projectsService.updateEvidencePolicy(
      projectId,
      authorization,
      dto,
    );
  }
}

