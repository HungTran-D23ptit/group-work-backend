import { Module } from '@nestjs/common';
import { InternalKanbanController } from '../kanban/internal-kanban.controller';
import { KanbanController } from '../kanban/kanban.controller';
import { KanbanService } from '../kanban/kanban.service';
import { ChecklistController } from './checklist.controller';
import { ChecklistService } from './checklist.service';
import { DueSoonReminderService } from './due-soon-reminder.service';
import { MyTasksController } from './my-tasks.controller';
import { ProjectAlertsService } from './project-alerts.service';
import { ProjectInsightsController } from './project-insights.controller';
import { ProjectProgressService } from './project-progress.service';
import { TaskQueryService } from './task-query.service';
import { TaskStoreModule } from './task-store.module';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

@Module({
  imports: [TaskStoreModule],
  controllers: [
    TasksController,
    ChecklistController,
    KanbanController,
    InternalKanbanController,
    MyTasksController,
    ProjectInsightsController,
  ],
  providers: [
    TasksService,
    ChecklistService,
    KanbanService,
    TaskQueryService,
    ProjectAlertsService,
    ProjectProgressService,
    DueSoonReminderService,
  ],
})
export class TasksModule {}
