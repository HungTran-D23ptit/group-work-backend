import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RequirementsEvidenceModule } from '../requirements-evidence/requirements-evidence.module';
import { DocumentsController } from './controllers/documents.controller';
import {
  ProjectDocumentEntity,
  ProjectDocumentSchema,
} from './schemas/project-document.schema';
import { DocumentManagementService } from './services/document-management.service';
import { DocumentQueryService } from './services/document-query.service';
import { DocumentRecordService } from './services/document-record.service';
import { DocumentUploadService } from './services/document-upload.service';

@Module({
  imports: [
    RequirementsEvidenceModule,
    MongooseModule.forFeature([
      { name: ProjectDocumentEntity.name, schema: ProjectDocumentSchema },
    ]),
  ],
  controllers: [DocumentsController],
  providers: [
    DocumentRecordService,
    DocumentQueryService,
    DocumentUploadService,
    DocumentManagementService,
  ],
})
export class DocumentsModule {}
