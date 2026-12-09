import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiGatewayTimeoutResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../../common/guards/project-membership.guard';
import { AuthenticatedRequest } from '../../../common/auth/auth.types';
import { DashboardStats } from '../dtos/dashboard-stats.dto';
import { DashboardService } from '../services/dashboard.service';

@ApiTags('Dashboard')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('analytics/projects/:projectId/dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get()
  @ResponseMessage('Lấy thống kê tổng quan dự án thành công')
  @ApiOperation({ summary: 'Get project dashboard statistics through the API Gateway' })
  @ApiParam({ name: 'projectId', type: String })
  @ApiOkResponse({ type: DashboardStats })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid authentication' })
  @ApiForbiddenResponse({ description: 'The authenticated user is not a project member' })
  @ApiServiceUnavailableResponse({ description: 'A dependency is unavailable' })
  @ApiGatewayTimeoutResponse({ description: 'A dependency timed out' })
  getDashboard(
    @Param('projectId') projectId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<DashboardStats> {
    const canViewMemberStats =
      request.projectRole === 'OWNER' ||
      Boolean(request.projectPermissions?.includes('report.manage'));
    return this.dashboardService.getDashboard(projectId, canViewMemberStats);
  }
}
