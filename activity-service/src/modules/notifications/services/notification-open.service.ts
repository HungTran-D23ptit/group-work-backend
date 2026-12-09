import { GoneException, Injectable } from '@nestjs/common';
import {
  ProjectRole,
  AuthenticatedUser,
} from '../../../common/access/project-access.types';
import {
  WorkClient,
  WorkObjectReference,
} from '../../../common/clients/work.client';
import { WorkspaceClient } from '../../../common/clients/workspace.client';
import {
  NotificationRecordService,
  NotificationResponse,
} from './notification-record.service';

export interface OpenedNotification {
  notification: NotificationResponse;
  role: ProjectRole;
  object: WorkObjectReference;
}

@Injectable()
export class NotificationOpenService {
  constructor(
    private readonly records: NotificationRecordService,
    private readonly workspaceClient: WorkspaceClient,
    private readonly workClient: WorkClient,
  ) {}

  async open(
    notificationId: string,
    user: AuthenticatedUser,
  ): Promise<OpenedNotification> {
    const notification = await this.records.getOwned(
      notificationId,
      user.userId,
    );

    const role = await this.workspaceClient.getProjectRole(
      notification.projectId,
      user.userId,
      user.authorization,
    );
    const object = await this.workClient.findObject(
      notification.projectId,
      notification.target.type,
      notification.target.id,
    );
    if (!object) {
      throw new GoneException(
        'The object referenced by this notification no longer exists',
      );
    }

    if (notification.readAt === null) {
      notification.readAt = new Date();
      await notification.save();
    }
    return { notification: this.records.toResponse(notification), role, object };
  }
}
