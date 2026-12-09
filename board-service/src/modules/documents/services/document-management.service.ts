import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { FileStorageService } from '../../../common/storage/file-storage.service';
import {
  ACTIVE_EVIDENCE_STATUSES,
  EvidenceRecordService,
  EvidenceResponse,
} from '../../requirements-evidence/services/evidence-record.service';
import { EvidenceSubmissionService } from '../../requirements-evidence/services/evidence-submission.service';
import { DocumentEvidenceLinkDto } from '../dtos/document-evidence-link.dto';
import { DocumentUpdateDto } from '../dtos/document-update.dto';
import {
  DocumentRecordService,
  DocumentResponse,
} from './document-record.service';

@Injectable()
export class DocumentManagementService {
  private readonly logger = new Logger(DocumentManagementService.name);

  constructor(
    private readonly recordService: DocumentRecordService,
    private readonly fileStorage: FileStorageService,
    private readonly evidenceRecordService: EvidenceRecordService,
    private readonly evidenceSubmissionService: EvidenceSubmissionService,
  ) {}

  async update(
    projectId: string,
    documentId: string,
    dto: DocumentUpdateDto,
    file: Express.Multer.File | undefined,
    access: ProjectAccessContext,
  ): Promise<DocumentResponse> {
    const document = await this.recordService.getDocument(projectId, documentId);
    this.recordService.assertCanManage(document, access);
    if (
      dto.title === undefined &&
      dto.description === undefined &&
      dto.tags === undefined &&
      !file
    ) {
      throw new BadRequestException('No document fields were provided');
    }
    if (file) {
      await this.assertNotUsedAsEvidence(
        projectId,
        documentId,
        'The file is used as evidence; upload a new document instead of replacing it',
      );
    }

    const stored = file
      ? await this.fileStorage.save('documents', file)
      : undefined;
    document.history.push(
      this.recordService.createRevision(document, access.userId),
    );
    if (dto.title !== undefined) document.title = dto.title.trim();
    if (dto.description !== undefined) document.description = dto.description;
    if (dto.tags !== undefined) document.tags = dto.tags;
    if (stored) {
      document.originalName = stored.originalName;
      document.mimeType = stored.mimeType;
      document.sizeBytes = stored.sizeBytes;
      document.storageKey = stored.storageKey;
    }
    document.version += 1;

    try {
      await document.save();
    } catch (error: unknown) {
      if (stored) {
        await this.fileStorage.remove('documents', stored.storageKey);
      }
      throw error;
    }
    return this.recordService.toResponse(document);
  }

  async remove(
    projectId: string,
    documentId: string,
    access: ProjectAccessContext,
  ): Promise<void> {
    const document = await this.recordService.getDocument(projectId, documentId);
    this.recordService.assertCanManage(document, access);
    await this.assertNotUsedAsEvidence(
      projectId,
      documentId,
      'The document is used as active evidence and cannot be deleted',
    );

    const everReferenced =
      (await this.evidenceRecordService.countDocumentReferences(
        projectId,
        documentId,
      )) > 0;
    document.deletedAt = new Date();
    document.deletedBy = access.userId;
    await document.save();

    if (!everReferenced) {
      const storageKeys = new Set([
        document.storageKey,
        ...document.history.map((revision) => revision.storageKey),
      ]);
      for (const storageKey of storageKeys) {
        await this.fileStorage
          .remove('documents', storageKey)
          .catch((error: unknown) =>
            this.logger.warn(
              `Could not remove document file ${storageKey}: ${String(error)}`,
            ),
          );
      }
    }
  }

  async linkAsEvidence(
    projectId: string,
    documentId: string,
    dto: DocumentEvidenceLinkDto,
    access: ProjectAccessContext,
  ): Promise<EvidenceResponse> {
    const document = await this.recordService.getDocument(projectId, documentId);
    return this.evidenceSubmissionService.submitDocument(
      projectId,
      {
        title: dto.title?.trim() || document.title,
        description: dto.description ?? document.description,
        taskId: dto.taskId,
        requirementIds: dto.requirementIds,
      },
      {
        documentId: document.id,
        documentVersion: document.version,
        storageKey: document.storageKey,
        originalName: document.originalName,
        mimeType: document.mimeType,
        sizeBytes: document.sizeBytes,
      },
      access,
    );
  }

  async findEvidenceReferences(
    projectId: string,
    documentId: string,
  ): Promise<EvidenceResponse[]> {
    await this.recordService.getDocument(projectId, documentId);
    const evidence = await this.evidenceRecordService.findByDocument(
      projectId,
      documentId,
    );
    return evidence.map((item) => this.evidenceRecordService.toResponse(item));
  }

  private async assertNotUsedAsEvidence(
    projectId: string,
    documentId: string,
    message: string,
  ): Promise<void> {
    const activeReferences =
      await this.evidenceRecordService.countDocumentReferences(
        projectId,
        documentId,
        ACTIVE_EVIDENCE_STATUSES,
      );
    if (activeReferences > 0) {
      throw new ConflictException(message);
    }
  }
}
