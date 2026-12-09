import { Global, Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { WorkClient } from './clients/work.client';
import { WorkspaceClient } from './clients/workspace.client';
import { HttpExceptionFilter } from './filters/http-exception.filter';
import { AuthenticatedUserGuard } from './guards/authenticated-user.guard';
import { InternalServiceGuard } from './guards/internal-service.guard';
import { ProjectMembershipGuard } from './guards/project-membership.guard';
import { ResponseInterceptor } from './interceptors/response.interceptor';
import { ResponseTimeInterceptor } from './interceptors/response-time.interceptor';

@Global()
@Module({
  imports: [HttpModule.register({ timeout: 3000, maxRedirects: 0 })],
  providers: [
    WorkspaceClient,
    WorkClient,
    AuthenticatedUserGuard,
    ProjectMembershipGuard,
    InternalServiceGuard,
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseTimeInterceptor },
  ],
  exports: [
    WorkspaceClient,
    WorkClient,
    AuthenticatedUserGuard,
    ProjectMembershipGuard,
    InternalServiceGuard,
  ],
})
export class CommonModule {}
