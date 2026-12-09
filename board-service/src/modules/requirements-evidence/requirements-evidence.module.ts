import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { TaskStoreModule } from '../tasks/task-store.module';
import { RequirementsEvidenceController } from './controllers/requirements-evidence.controller';
import {
  EvidenceEntity,
  EvidenceSchema,
} from './schemas/evidence.schema';
import {
  RequirementEvidenceLinkEntity,
  RequirementEvidenceLinkSchema,
} from './schemas/requirement-evidence-link.schema';
import { EvidenceLifecycleService } from './services/evidence-lifecycle.service';
import { EvidenceQueryService } from './services/evidence-query.service';
import { EvidenceRecordService } from './services/evidence-record.service';
import { EvidenceSubmissionService } from './services/evidence-submission.service';
import { EvidenceStorageService } from './services/evidence-storage.service';
import { ProjectResourceService } from './services/project-resource.service';
import { RequirementEvidenceService } from './services/requirement-evidence.service';

@Module({
  imports: [
    TaskStoreModule,
    MongooseModule.forFeature([
      { name: EvidenceEntity.name, schema: EvidenceSchema },
      {
        name: RequirementEvidenceLinkEntity.name,
        schema: RequirementEvidenceLinkSchema,
      },
    ]),
  ],
  controllers: [RequirementsEvidenceController],
  providers: [
    ProjectResourceService,
    EvidenceStorageService,
    EvidenceRecordService,
    EvidenceQueryService,
    EvidenceSubmissionService,
    EvidenceLifecycleService,
    RequirementEvidenceService,
  ],
  exports: [
    ProjectResourceService,
    EvidenceRecordService,
    EvidenceSubmissionService,
  ],
})
export class RequirementsEvidenceModule {}
