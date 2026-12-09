import { Module } from '@nestjs/common';
import { TaskStoreModule } from '../tasks/task-store.module';
import { LabelsController } from './labels.controller';
import { LabelsService } from './labels.service';

@Module({
  imports: [TaskStoreModule],
  controllers: [LabelsController],
  providers: [LabelsService],
})
export class LabelsModule {}
