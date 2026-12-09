import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  INTERNAL_TOKEN_HEADER,
  InternalServiceGuard,
} from '../../../common/guards/internal-service.guard';
import {
  InternalProjectTask,
  ObjectLookupService,
} from '../services/object-lookup.service';

@ApiTags('Internal - Work Tasks')
@ApiHeader({ name: INTERNAL_TOKEN_HEADER, required: true })
@UseGuards(InternalServiceGuard)
@Controller('internal/projects/:projectId/tasks')
export class InternalTasksController {
  constructor(private readonly lookupService: ObjectLookupService) {}

  @Get()
  @ApiOperation({
    summary: 'List active tasks of a project for internal analytics consumption',
    description: 'Service-to-service only; not routed by the API Gateway.',
  })
  async listProjectTasks(
    @Param('projectId') projectId: string,
  ): Promise<InternalProjectTask[]> {
    return this.lookupService.listProjectTasks(projectId);
  }
}
