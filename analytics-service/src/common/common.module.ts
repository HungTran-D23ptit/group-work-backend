import { AnalyticsPermissionsService } from './access/analytics-permissions.service';
import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { WorkClient } from './clients/work.client';
import { WorkspaceClient } from './clients/workspace.client';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthClient } from './auth/auth.client';
import { SessionController } from './auth/session.controller';
import { AuthenticationGuard } from './guards/authentication.guard';

import { environmentValidationSchema } from './config/environment.validation';
import { ResponseInterceptor } from './interceptors/response.interceptor';
import { ResponseExceptionFilter } from './filters/exception.filter';

@Module({
  imports: [
    HttpModule.register({ timeout: 1500, maxRedirects: 0 }),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validationSchema: environmentValidationSchema,
      validationOptions: {
        allowUnknown: true,
        abortEarly: false,
      },
    }),
  ],
  controllers: [SessionController],
  providers: [
    AuthClient,
    AnalyticsPermissionsService,
    WorkspaceClient,
    WorkClient,


    { provide: APP_GUARD, useClass: AuthenticationGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: ResponseExceptionFilter },
  ],
  exports: [ConfigModule, AnalyticsPermissionsService, WorkspaceClient, WorkClient],
})
export class CommonModule { }
