import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { WorkClient } from '../../common/clients/work.client';
import { WorkspaceClient } from '../../common/clients/workspace.client';
import { ProjectMembershipGuard } from '../../common/guards/project-membership.guard';
import { DashboardController } from './controllers/dashboard.controller';
import { DashboardService } from './services/dashboard.service';

@Module({
  imports: [HttpModule.register({ timeout: 1500, maxRedirects: 0 })],
  controllers: [DashboardController],
  providers: [DashboardService, ProjectMembershipGuard, WorkspaceClient, WorkClient],
})
export class DashboardModule {}
