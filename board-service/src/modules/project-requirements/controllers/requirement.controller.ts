import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { LogActivity } from '../../../common/decorators/log-activity.decorator';
import { ProjectAccess } from '../../../common/decorators/project-access.decorator';
import { ProjectPermissions } from '../../../common/decorators/project-permissions.decorator';
import { ProjectRoles } from '../../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../../common/guards/project-membership.guard';
import { WORK_ROLES } from '../../work-shared/work-policy';
import { CreateRequirementDto, RequirementQueryDto, UpdateRequirementDto } from '../dtos/requirement.dto';
import { RequirementResponse, RequirementService } from '../services/requirement.service';

const log = (action: string, verb: string) =>
  LogActivity<RequirementResponse>({
    action,
    entityType: 'REQUIREMENT',
    entityId: ({ response }) => response.id,
    summary: ({ response }) => `${verb} requirement ${response.code}: ${response.title}`,
    metadata: ({ response }) => ({ code: response.code }),
  });

@ApiTags('Work - Project Requirements')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId/requirements')
export class RequirementController {
  constructor(private readonly service: RequirementService) {}

  @Post()
  @ProjectRoles(...WORK_ROLES.managers)
  @ProjectPermissions('requirement.manage')
  @ResponseMessage('Tạo yêu cầu dự án thành công')
  @log('REQUIREMENT_CREATED', 'Created')
  @ApiOperation({ summary: 'Create a project requirement (Owner); code REQ-xxx is assigned automatically' })
  create(@Param('projectId') projectId: string, @Body() dto: CreateRequirementDto, @ProjectAccess() access: ProjectAccessContext) {
    return this.service.create(projectId, dto, access);
  }

  @Get()
  @ResponseMessage('Lấy danh sách yêu cầu dự án thành công')
  @ApiOperation({ summary: 'List requirements with acceptance state and evidence link counts' })
  list(@Param('projectId') projectId: string, @Query() query: RequirementQueryDto) {
    return this.service.list(projectId, query);
  }

  @Get(':requirementId')
  @ResponseMessage('Lấy chi tiết yêu cầu dự án thành công')
  @ApiOperation({ summary: 'Get one requirement' })
  get(@Param('projectId') projectId: string, @Param('requirementId') requirementId: string) {
    return this.service.get(projectId, requirementId);
  }

  @Patch(':requirementId')
  @ProjectRoles(...WORK_ROLES.managers)
  @ProjectPermissions('requirement.manage')
  @ResponseMessage('Cập nhật yêu cầu dự án thành công')
  @log('REQUIREMENT_UPDATED', 'Updated')
  @ApiOperation({ summary: 'Update a requirement (Owner); accepted requirements are locked' })
  @ApiResponse({ status: 409, description: 'Requirement already accepted' })
  update(
    @Param('projectId') projectId: string,
    @Param('requirementId') requirementId: string,
    @Body() dto: UpdateRequirementDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.update(projectId, requirementId, dto, access);
  }

  @Delete(':requirementId')
  @ProjectRoles(...WORK_ROLES.managers)
  @ProjectPermissions('requirement.manage')
  @ResponseMessage('Xóa yêu cầu dự án thành công')
  @log('REQUIREMENT_DELETED', 'Deleted')
  @ApiOperation({ summary: 'Soft delete a requirement (Owner); blocked when evidence is linked' })
  @ApiResponse({ status: 409, description: 'Requirement has linked evidence' })
  remove(
    @Param('projectId') projectId: string,
    @Param('requirementId') requirementId: string,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.service.remove(projectId, requirementId, access);
  }
}
