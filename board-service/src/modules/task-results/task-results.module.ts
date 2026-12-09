import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RequirementsEvidenceModule } from '../requirements-evidence/requirements-evidence.module';
import { WorkSharedModule } from '../work-shared/work-shared.module';
import { TaskStoreModule } from '../tasks/task-store.module';
import { TaskResultsController } from './controllers/task-results.controller';
import {
  TaskResultEntity,
  TaskResultSchema,
} from './schemas/task-result.schema';
import { TaskReferenceService } from './services/task-reference.service';
import { TaskResultHistoryService } from './services/task-result-history.service';
import { TaskResultRecordService } from './services/task-result-record.service';
import { TaskResultReviewService } from './services/task-result-review.service';
import { TaskResultSubmissionService } from './services/task-result-submission.service';

@Module({
  imports: [
    RequirementsEvidenceModule,
    WorkSharedModule,
    TaskStoreModule,
    MongooseModule.forFeature([
      { name: TaskResultEntity.name, schema: TaskResultSchema },
    ]),
  ],
  controllers: [TaskResultsController],
  providers: [
    TaskReferenceService,
    TaskResultRecordService,
    TaskResultSubmissionService,
    TaskResultReviewService,
    TaskResultHistoryService,
  ],
})
export class TaskResultsModule {}
