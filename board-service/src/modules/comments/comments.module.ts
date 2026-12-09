import { Module } from '@nestjs/common';
import { TaskStoreModule } from '../tasks/task-store.module';
import { CommentsController } from './comments.controller';
import { CommentsService } from './comments.service';

@Module({
  imports: [TaskStoreModule],
  controllers: [CommentsController],
  providers: [CommentsService],
})
export class CommentsModule {}
