import { Body, Controller, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import {
  INTERNAL_TOKEN_HEADER,
  InternalServiceGuard,
} from '../../../common/guards/internal-service.guard';
import { ActivityEventDto } from '../dtos/activity-event.dto';
import {
  ActivityIngestionService,
  IngestionResult,
} from '../services/activity-ingestion.service';

@ApiTags('Internal - Activities')
@ApiHeader({ name: INTERNAL_TOKEN_HEADER, required: true })
@UseGuards(InternalServiceGuard)
@Controller('internal/activities')
export class InternalActivitiesController {
  constructor(private readonly ingestion: ActivityIngestionService) {}

  @Post()
  @ApiOperation({
    summary: 'Record an activity event from Workspace, Work or Assessment',
    description:
      'Idempotent by eventId; also fans out the attached notification. Not routed by the API Gateway.',
  })
  @ApiResponse({ status: HttpStatus.CREATED, description: 'Event recorded' })
  @ApiResponse({ status: HttpStatus.OK, description: 'Duplicate event ignored' })
  async record(
    @Body() event: ActivityEventDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<IngestionResult> {
    const result = await this.ingestion.record(event);
    response.status(result.created ? HttpStatus.CREATED : HttpStatus.OK);
    return result;
  }
}
