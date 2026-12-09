import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { FileStorageService } from '../../../common/storage/file-storage.service';
import { DocumentUploadDto } from '../dtos/document-upload.dto';
import { ProjectDocumentEntity } from '../schemas/project-document.schema';
import {
  DocumentRecordService,
  DocumentResponse,
} from './document-record.service';

@Injectable()
export class DocumentUploadService {
  constructor(
    @InjectModel(ProjectDocumentEntity.name)
    private readonly documentModel: Model<ProjectDocumentEntity>,
    private readonly recordService: DocumentRecordService,
    private readonly fileStorage: FileStorageService,
  ) {}

  async upload(
    projectId: string,
    dto: DocumentUploadDto,
    file: Express.Multer.File | undefined,
    access: ProjectAccessContext,
  ): Promise<DocumentResponse> {
    this.recordService.assertCanUpload(access);
    if (!file) {
      throw new BadRequestException('A file is required');
    }

    const stored = await this.fileStorage.save('documents', file);
    try {
      const document = await this.documentModel.create({
        projectId,
        title: dto.title.trim(),
        description: dto.description ?? '',
        tags: dto.tags ?? [],
        originalName: stored.originalName,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        storageKey: stored.storageKey,
        uploadedBy: access.userId,
      });
      return this.recordService.toResponse(document);
    } catch (error: unknown) {
      await this.fileStorage.remove('documents', stored.storageKey);
      throw error;
    }
  }
}
