import { Module } from '@nestjs/common';
import { InternalTasksController } from './controllers/internal-tasks.controller';
import { ObjectLookupController } from './controllers/object-lookup.controller';
import { ObjectLookupService } from './services/object-lookup.service';

@Module({
  controllers: [ObjectLookupController, InternalTasksController],
  providers: [ObjectLookupService],
})
export class ObjectLookupModule {}
