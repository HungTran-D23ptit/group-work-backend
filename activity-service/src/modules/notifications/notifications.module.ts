import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { InternalNotificationsController } from './controllers/internal-notifications.controller';
import { NotificationsController } from './controllers/notifications.controller';
import {
  NotificationEntity,
  NotificationSchema,
} from './schemas/notification.schema';
import { NotificationDispatchService } from './services/notification-dispatch.service';
import { NotificationInboxService } from './services/notification-inbox.service';
import { NotificationOpenService } from './services/notification-open.service';
import { NotificationRecordService } from './services/notification-record.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: NotificationEntity.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [NotificationsController, InternalNotificationsController],
  providers: [
    NotificationRecordService,
    NotificationDispatchService,
    NotificationInboxService,
    NotificationOpenService,
  ],
  exports: [NotificationDispatchService],
})
export class NotificationsModule {}
