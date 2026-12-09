import {
  BadRequestException,
  Controller,
  Get,
  Param,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  INTERNAL_TOKEN_HEADER,
  InternalServiceGuard,
} from '../../../common/guards/internal-service.guard';
import {
  isNotificationTargetType,
  ObjectLookupService,
  WorkObjectReference,
} from '../services/object-lookup.service';

@ApiTags('Internal - Work Objects')
@ApiHeader({ name: INTERNAL_TOKEN_HEADER, required: true })
@UseGuards(InternalServiceGuard)
@Controller('internal/projects/:projectId/objects')
export class ObjectLookupController {
  constructor(private readonly lookupService: ObjectLookupService) {}

  @Get(':objectType/:objectId')
  @ApiOperation({
    summary: 'Check that a Work object still exists in a project',
    description: 'Service-to-service only; not routed by the API Gateway.',
  })
  find(
    @Param('projectId') projectId: string,
    @Param('objectType') objectType: string,
    @Param('objectId') objectId: string,
  ): Promise<WorkObjectReference> {
    const type = objectType.toUpperCase();
    if (!isNotificationTargetType(type)) {
      throw new BadRequestException(`Unknown object type: ${objectType}`);
    }
    return this.lookupService.find(projectId, type, objectId);
  }
}
