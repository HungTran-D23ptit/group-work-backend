import { Module } from '@nestjs/common';
import { TaskStoreModule } from '../tasks/task-store.module';
import { TaskUnblockNotifier } from './task-unblock.notifier';
import { WorkTaskRepository } from './work-task.repository';

@Module({
  imports: [TaskStoreModule],
  providers: [WorkTaskRepository, TaskUnblockNotifier],
  exports: [WorkTaskRepository, TaskUnblockNotifier],
})
export class WorkSharedModule {}
