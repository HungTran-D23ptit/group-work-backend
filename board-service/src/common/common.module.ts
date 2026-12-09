import { Global, Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ActivityClient } from './clients/activity.client';
import { WorkspaceClient } from './clients/workspace.client';
import { HttpExceptionFilter } from './filters/http-exception.filter';
import { InternalServiceGuard } from './guards/internal-service.guard';
import { ProjectMembershipGuard } from './guards/project-membership.guard';
import { ActivityLogInterceptor } from './interceptors/activity-log.interceptor';
import { ResponseInterceptor } from './interceptors/response.interceptor';
import {
  ActivityOutboxEntity,
  ActivityOutboxSchema,
} from './schemas/activity-outbox.schema';
import { ActivityPublisherService } from './services/activity-publisher.service';
import { FileStorageService } from './storage/file-storage.service';

@Global()
@Module({
  imports: [
    HttpModule.register({ timeout: 3000, maxRedirects: 0 }),
    MongooseModule.forFeature([
      { name: ActivityOutboxEntity.name, schema: ActivityOutboxSchema },
    ]),
  ],
  providers: [
    WorkspaceClient,
    ActivityClient,
    ActivityPublisherService,
    ProjectMembershipGuard,
    InternalServiceGuard,
    FileStorageService,
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ActivityLogInterceptor },
  ],
  exports: [
    HttpModule,
    WorkspaceClient,
    ActivityClient,
    ActivityPublisherService,
    ProjectMembershipGuard,
    InternalServiceGuard,
    FileStorageService,
  ],
})
export class CommonModule {}
