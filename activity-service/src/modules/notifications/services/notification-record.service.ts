import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import {
  NotificationDocument,
  NotificationEntity,
} from '../schemas/notification.schema';

export type NotificationResponse = Omit<
  NotificationEntity,
  'sourceEventId'
> & {
  id: string;
  isRead: boolean;
};

@Injectable()
export class NotificationRecordService {
  constructor(
    @InjectModel(NotificationEntity.name)
    private readonly notificationModel: Model<NotificationEntity>,
  ) {}

  get model(): Model<NotificationEntity> {
    return this.notificationModel;
  }

  async getOwned(
    notificationId: string,
    recipientId: string,
  ): Promise<NotificationDocument> {
    const notification = isValidObjectId(notificationId)
      ? await this.notificationModel.findOne({
          _id: notificationId,
          recipientId,
        })
      : null;
    if (!notification) {
      throw new NotFoundException('Notification not found');
    }
    return notification;
  }

  toResponse(notification: NotificationDocument): NotificationResponse {
    return {
      id: notification.id,
      recipientId: notification.recipientId,
      projectId: notification.projectId,
      type: notification.type,
      title: notification.title,
      body: notification.body,
      actorId: notification.actorId,
      target: {
        type: notification.target.type,
        id: notification.target.id,
        taskId: notification.target.taskId,
      },
      readAt: notification.readAt,
      isRead: notification.readAt !== null,
      createdAt: notification.createdAt,
      updatedAt: notification.updatedAt,
    };
  }
}
