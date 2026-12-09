import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ActivityEventDto } from '../dtos/activity-event.dto';
import { ActivityEntity } from '../schemas/activity.schema';
import { NotificationDispatchService } from '../../notifications/services/notification-dispatch.service';
import { ActivityResponse, toActivityResponse } from './activity-response';

export interface IngestionResult {
  created: boolean;
  activity: ActivityResponse;
  notificationsCreated: number;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

@Injectable()
export class ActivityIngestionService {
  private readonly logger = new Logger(ActivityIngestionService.name);

  constructor(
    @InjectModel(ActivityEntity.name)
    private readonly activityModel: Model<ActivityEntity>,
    private readonly notifications: NotificationDispatchService,
  ) {}

  async record(event: ActivityEventDto): Promise<IngestionResult> {
    let created = false;
    let activity = await this.activityModel.findOne({ eventId: event.eventId });
    if (!activity) {
      try {
        activity = await this.activityModel.create({
          eventId: event.eventId,
          source: event.source,
          projectId: event.projectId,
          actorId: event.actorId,
          actorName: event.actorName ?? null,
          action: event.action,
          entityType: event.entityType,
          entityId: event.entityId,
          summary: event.summary,
          metadata: event.metadata ?? {},
          occurredAt: new Date(event.occurredAt),
        });
        created = true;
      } catch (error: unknown) {
        if (!isDuplicateKeyError(error)) {
          throw error;
        }
        activity = await this.activityModel.findOne({ eventId: event.eventId });
        if (!activity) {
          throw error;
        }
      }
    }

    const notificationsCreated = await this.dispatchNotification(event);
    return {
      created,
      activity: toActivityResponse(activity),
      notificationsCreated,
    };
  }

  private async dispatchNotification(event: ActivityEventDto): Promise<number> {
    if (!event.notification || event.notification.recipientIds.length === 0) {
      return 0;
    }
    const result = await this.notifications.dispatch({
      sourceEventId: event.eventId,
      projectId: event.projectId,
      recipientIds: event.notification.recipientIds,
      type: event.notification.type,
      title: event.notification.title,
      body: event.summary,
      actorId: event.actorId,
      target: {
        type: event.notification.target.type,
        id: event.notification.target.id,
        taskId: event.notification.target.taskId ?? null,
      },
    });
    if (result.created > 0) {
      this.logger.log(
        `Event ${event.eventId} created ${result.created} notification(s)`,
      );
    }
    return result.created;
  }
}
