import { Controller, Get, Injectable, Module, Optional, Param, ServiceUnavailableException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { CommonModule } from '../../common/common.module';
import { AnalyticsPermissionsService } from '../../common/access/analytics-permissions.service';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { AuthenticatedUser } from '../../common/auth/auth.types';
import { AnalysisTask, calculateOverview, validateSourceTasks } from './analysis.calculator';
import { buildTaskTraces, mapWorkTasks, SourceDataQuality, TaskSourceResult } from './board-task.source';
import { WorkClient } from '../../common/clients/work.client';

@Injectable()
export class AnalysisSource {
  constructor(@Optional() private readonly work?: WorkClient) {}

  async tasks(projectId: string): Promise<AnalysisTask[]> {
    return (await this.load(projectId)).tasks;
  }

  async load(projectId: string): Promise<TaskSourceResult> {
    if (!this.work) throw new ServiceUnavailableException('Board service client is unavailable');
    const source = await this.work.getReportSource(projectId);
    const traces = source.evidences ? buildTaskTraces(source.evidences) : null;
    return mapWorkTasks(source.tasks, source.results, traces);
  }
}

@ApiTags('Analysis')
@ApiBearerAuth()
@Controller('analytics/projects/:projectId/analysis')
export class AnalysisController {
  constructor(
    private readonly access: AnalyticsPermissionsService,
    private readonly source: AnalysisSource,
  ) {}

  private async loadValidatedTasks(projectId: string): Promise<{ tasks: AnalysisTask[]; sourceQuality?: SourceDataQuality }> {
    const { tasks: rawTasks, sourceQuality } = await this.source.load(projectId);
    try {
      return { tasks: validateSourceTasks(rawTasks), ...(sourceQuality ? { sourceQuality } : {}) };
    } catch {
      throw new ServiceUnavailableException('Task analytics source returned invalid data');
    }
  }

  @Get('capabilities')
  @ResponseMessage('Lấy quyền phân tích và báo cáo của người dùng thành công')
  @ApiOperation({ summary: 'Resolve effective analytics/report permissions for current user in project' })
  @ApiParam({ name: 'projectId', example: 'project-id' })
  async capabilities(
    @Param('projectId') projectId: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    return this.access.resolve(user, projectId);
  }

  @Get('overview')
  @ResponseMessage('Lấy tổng quan phân tích dự án thành công')
  @ApiOperation({ summary: 'Compute live project task overview without date filtering' })
  @ApiParam({ name: 'projectId', example: 'project-id' })
  async overview(
    @Param('projectId') projectId: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    await this.access.require(user, projectId, 'analytics.view');
    const { tasks, sourceQuality } = await this.loadValidatedTasks(projectId);
    return {
      ...calculateOverview(tasks),
      dataSource: 'BOARD',
      ...(sourceQuality ? { sourceQuality } : {}),
    };
  }

  @Get('workload')
  @ResponseMessage('Lấy phân bổ khối lượng công việc theo thành viên thành công')
  @ApiOperation({ summary: 'Compute active task workload grouped by assignee' })
  @ApiParam({ name: 'projectId', example: 'project-id' })
  async workload(
    @Param('projectId') projectId: string,
    @AuthUser() user: AuthenticatedUser,
  ) {
    await this.access.require(user, projectId, 'analytics.view');
    const tasks = (await this.loadValidatedTasks(projectId)).tasks.filter((t) => !t.cancelled);
    calculateOverview(tasks);
    return [...new Set(tasks.map((t) => t.assigneeId))].map((userId) => ({
      userId,
      taskCount: tasks.filter((t) => t.assigneeId === userId).length,
    }));
  }
}

@Module({
  imports: [CommonModule],
  controllers: [AnalysisController],
  providers: [AnalysisSource],
  exports: [AnalysisSource],
})
export class AnalysisModule {}
