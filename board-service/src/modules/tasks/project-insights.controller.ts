import { BadRequestException, Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiGatewayTimeoutResponse, ApiOkResponse,
  ApiOperation, ApiServiceUnavailableResponse, ApiTags, ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ProjectAccessContext, ProjectRole } from '../../common/access/project-access.types';
import { ProjectAccess, RequireExistingProject } from '../../common/decorators/project-access.decorator';
import { ProjectRoles } from '../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../common/guards/project-membership.guard';
import { ProjectAlertsService } from './project-alerts.service';
import { PersonalProgressDto, ProjectAlertsDto, ProjectAlertsQueryDto, TeamProgressDto } from './project-insights.dto';
import { ProjectProgressService } from './project-progress.service';

@ApiTags('Work - Alerts and Progress')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid authentication' })
@ApiForbiddenResponse({ description: 'Project membership or required role is missing' })
@ApiServiceUnavailableResponse({ description: 'A required service is unavailable' })
@ApiGatewayTimeoutResponse({ description: 'A required service timed out' })
@RequireExistingProject()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId')
export class ProjectInsightsController {
  constructor(private readonly alerts: ProjectAlertsService, private readonly progress: ProjectProgressService) {}

  @Get('alerts')
  @ResponseMessage('Lấy danh sách cảnh báo dự án thành công')
  @ApiOperation({ summary: 'List project alerts within the current member’s read scope' })
  @ApiBadRequestResponse({ description: 'Invalid alert type, due-soon window, or pagination' })
  @ApiOkResponse({ type: ProjectAlertsDto })
  listAlerts(
    @Param('projectId') projectId: string,
    @Query() query: ProjectAlertsQueryDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.alerts.list(projectId, access.role, query);
  }

  @Get('progress')
  @ProjectRoles(ProjectRole.OWNER)
  @ResponseMessage('Lấy tiến độ và khối lượng công việc của nhóm thành công')
  @ApiOperation({ summary: 'Read progress and current workload for each member as project Owner' })
  @ApiOkResponse({ type: TeamProgressDto })
  teamProgress(@Param('projectId') projectId: string, @ProjectAccess() access: ProjectAccessContext) {
    return this.progress.team(projectId, access.authorization);
  }

  @Get('progress/me')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ResponseMessage('Lấy tiến độ công việc cá nhân thành công')
  @ApiOperation({
    summary: 'Read the authenticated member’s progress and current workload',
    description: 'The member is determined from the Bearer token.',
  })
  @ApiBadRequestResponse({ description: 'userId was supplied by the client' })
  @ApiOkResponse({ type: PersonalProgressDto })
  personalProgress(
    @Param('projectId') projectId: string,
    @ProjectAccess() access: ProjectAccessContext,
    @Query('userId') userId?: unknown,
  ) {
    if (userId !== undefined) throw new BadRequestException('Không được truyền userId, hệ thống tự xác định theo tài khoản đăng nhập');
    return this.progress.personal(projectId, access.userId);
  }
}
