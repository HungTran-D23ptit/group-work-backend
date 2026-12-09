import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { INTERNAL_TOKEN_HEADER, InternalServiceGuard } from '../../../common/guards/internal-service.guard';
import { ReportSourcePayload, ReportSourceService } from '../services/report-source.service';

@ApiTags('Internal - Report Source')
@ApiHeader({ name: INTERNAL_TOKEN_HEADER, required: true })
@UseGuards(InternalServiceGuard)
@Controller('internal/projects/:projectId/report-source')
export class ReportSourceController {
  constructor(private readonly source: ReportSourceService) {}

  @Get()
  @ApiOperation({
    summary: 'Tasks, submissions and evidence statuses of a project for report snapshots',
    description: 'Service-to-service only (analytics-service); not routed by the API Gateway.',
  })
  load(@Param('projectId') projectId: string): Promise<ReportSourcePayload> {
    return this.source.load(projectId);
  }
}
