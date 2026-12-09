import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { WorkSharedModule } from '../work-shared/work-shared.module';
import { TaskExtensionController } from './controllers/task-extension.controller';
import { ExtensionRequestEntity, ExtensionRequestSchema } from './schemas/extension-request.schema';
import { TaskExtensionService } from './services/task-extension.service';

@Module({
  imports: [
    WorkSharedModule,
    MongooseModule.forFeature([{ name: ExtensionRequestEntity.name, schema: ExtensionRequestSchema }]),
  ],
  controllers: [TaskExtensionController],
  providers: [TaskExtensionService],
})
export class TaskExtensionsModule {}
