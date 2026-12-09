import { Injectable } from '@nestjs/common';
import { FilterQuery } from 'mongoose';
import { Paginated } from '../../../common/interfaces/api-response.interface';
import { resolvePage, toPage } from '../../../common/utils/pagination';
import {
  NotificationQueryDto,
  NotificationScopeDto,
} from '../dtos/notification-query.dto';
import { NotificationEntity } from '../schemas/notification.schema';
import {
  NotificationRecordService,
  NotificationResponse,
} from './notification-record.service';

export interface UnreadCountResponse {
  unread: number;
  projectId: string | null;
}

export interface MarkAllReadResponse {
  updated: number;
}

@Injectable()
export class NotificationInboxService {
  constructor(private readonly records: NotificationRecordService) {}

  async findMany(
    recipientId: string,
    query: NotificationQueryDto,
  ): Promise<Paginated<NotificationResponse>> {
    const filter = this.scope(recipientId, query);
    if (query.unread === true) {
      filter.readAt = null;
    } else if (query.unread === false) {
      filter.readAt = { $ne: null };
    }
    if (query.type) {
      filter.type = query.type;
    }

    const page = resolvePage(query);
    const [documents, total] = await Promise.all([
      this.records.model
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(page.skip)
        .limit(page.limit),
      this.records.model.countDocuments(filter),
    ]);
    return toPage(documents, total, page, (document) =>
      this.records.toResponse(document),
    );
  }

  async countUnread(
    recipientId: string,
    query: NotificationScopeDto,
  ): Promise<UnreadCountResponse> {
    const unread = await this.records.model.countDocuments({
      ...this.scope(recipientId, query),
      readAt: null,
    });
    return { unread, projectId: query.projectId ?? null };
  }

  async markRead(
    notificationId: string,
    recipientId: string,
  ): Promise<NotificationResponse> {
    const notification = await this.records.getOwned(
      notificationId,
      recipientId,
    );
    if (notification.readAt === null) {
      notification.readAt = new Date();
      await notification.save();
    }
    return this.records.toResponse(notification);
  }

  async markAllRead(
    recipientId: string,
    query: NotificationScopeDto,
  ): Promise<MarkAllReadResponse> {
    const result = await this.records.model.updateMany(
      { ...this.scope(recipientId, query), readAt: null },
      { $set: { readAt: new Date() } },
    );
    return { updated: result.modifiedCount };
  }

  private scope(
    recipientId: string,
    query: NotificationScopeDto,
  ): FilterQuery<NotificationEntity> {
    const filter: FilterQuery<NotificationEntity> = { recipientId };
    if (query.projectId) {
      filter.projectId = query.projectId;
    }
    return filter;
  }
}
