import { Module } from '@nestjs/common';
import { WorkSharedModule } from '../work-shared/work-shared.module';
import { TaskDependencyController } from './controllers/task-dependency.controller';
import { TaskDependencyService } from './services/task-dependency.service';

@Module({
  imports: [WorkSharedModule],
  controllers: [TaskDependencyController],
  providers: [TaskDependencyService],
})
export class TaskDependenciesModule {}
