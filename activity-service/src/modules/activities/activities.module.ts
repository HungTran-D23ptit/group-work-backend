import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NotificationsModule } from '../notifications/notifications.module';
import { ActivitiesController } from './controllers/activities.controller';
import { InternalActivitiesController } from './controllers/internal-activities.controller';
import { ActivityEntity, ActivitySchema } from './schemas/activity.schema';
import { ActivityIngestionService } from './services/activity-ingestion.service';
import { ActivityQueryService } from './services/activity-query.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ActivityEntity.name, schema: ActivitySchema },
    ]),
    NotificationsModule,
  ],
  controllers: [ActivitiesController, InternalActivitiesController],
  providers: [ActivityIngestionService, ActivityQueryService],
})
export class ActivitiesModule {}
