import { Injectable } from '@nestjs/common';
import { NotificationTarget } from '../../../common/interfaces/activity-event.interface';
import { NotificationRecordService } from './notification-record.service';

export interface NotificationDispatchRequest {
  sourceEventId: string;
  projectId: string;
  recipientIds: readonly string[];
  type: string;
  title: string;
  body?: string;
  actorId?: string | null;
  target: NotificationTarget;
}

export interface NotificationDispatchResult {
  requested: number;
  created: number;
}

@Injectable()
export class NotificationDispatchService {
  constructor(private readonly records: NotificationRecordService) {}

  async dispatch(
    request: NotificationDispatchRequest,
  ): Promise<NotificationDispatchResult> {
    const recipients = [...new Set(request.recipientIds)].filter(
      (recipientId) => recipientId.length > 0 && recipientId !== request.actorId,
    );
    if (recipients.length === 0) {
      return { requested: 0, created: 0 };
    }

    const result = await this.records.model.bulkWrite(
      recipients.map((recipientId) => ({
        updateOne: {
          filter: { sourceEventId: request.sourceEventId, recipientId },
          update: {
            $setOnInsert: {
              sourceEventId: request.sourceEventId,
              recipientId,
              projectId: request.projectId,
              type: request.type,
              title: request.title,
              body: request.body ?? '',
              actorId: request.actorId ?? null,
              target: {
                type: request.target.type,
                id: request.target.id,
                taskId: request.target.taskId ?? null,
              },
              readAt: null,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    return { requested: recipients.length, created: result.upsertedCount };
  }
}
