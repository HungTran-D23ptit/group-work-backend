import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  INTERNAL_TOKEN_HEADER,
  InternalServiceGuard,
} from '../../../common/guards/internal-service.guard';
import { NotificationCreateDto } from '../dtos/notification-create.dto';
import { NotificationDispatchService } from '../services/notification-dispatch.service';

@ApiTags('Internal - Notifications')
@ApiHeader({ name: INTERNAL_TOKEN_HEADER, required: true })
@UseGuards(InternalServiceGuard)
@Controller('internal/notifications')
export class InternalNotificationsController {
  constructor(private readonly dispatcher: NotificationDispatchService) {}

  @Post()
  @ApiOperation({
    summary: 'Create notifications for recipients (idempotent by sourceEventId)',
    description: 'Service-to-service only; not routed by the API Gateway.',
  })
  create(@Body() dto: NotificationCreateDto) {
    return this.dispatcher.dispatch({
      sourceEventId: dto.sourceEventId,
      projectId: dto.projectId,
      recipientIds: dto.recipientIds,
      type: dto.type,
      title: dto.title,
      body: dto.body,
      actorId: dto.actorId ?? null,
      target: {
        type: dto.target.type,
        id: dto.target.id,
        taskId: dto.target.taskId ?? null,
      },
    });
  }
}
