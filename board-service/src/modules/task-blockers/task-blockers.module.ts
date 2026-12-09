import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { WorkSharedModule } from '../work-shared/work-shared.module';
import { TaskBlockerController } from './controllers/task-blocker.controller';
import { TaskBlockerEntity, TaskBlockerSchema } from './schemas/task-blocker.schema';
import { TaskBlockerService } from './services/task-blocker.service';

@Module({
  imports: [
    WorkSharedModule,
    MongooseModule.forFeature([{ name: TaskBlockerEntity.name, schema: TaskBlockerSchema }]),
  ],
  controllers: [TaskBlockerController],
  providers: [TaskBlockerService],
})
export class TaskBlockersModule {}
