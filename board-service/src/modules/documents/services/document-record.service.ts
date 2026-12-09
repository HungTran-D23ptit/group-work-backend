import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  canWrite,
  ProjectAccessContext,
  ProjectRole,
} from '../../../common/access/project-access.types';
import {
  DocumentRevision,
  ProjectDocumentDocument,
  ProjectDocumentEntity,
} from '../schemas/project-document.schema';

export type DocumentResponse = Omit<
  ProjectDocumentEntity,
  'storageKey' | 'history' | 'deletedAt' | 'deletedBy'
> & {
  id: string;
  history: Array<Omit<DocumentRevision, 'storageKey'>>;
};

@Injectable()
export class DocumentRecordService {
  constructor(
    @InjectModel(ProjectDocumentEntity.name)
    private readonly documentModel: Model<ProjectDocumentEntity>,
  ) {}

  async getDocument(
    projectId: string,
    documentId: string,
  ): Promise<ProjectDocumentDocument> {
    const document = await this.documentModel
      .findOne({ _id: documentId, projectId, deletedAt: null })
      .exec();
    if (!document) {
      throw new NotFoundException('Document was not found in this project');
    }
    return document;
  }

  assertCanUpload(access: ProjectAccessContext): void {
    if (!canWrite(access.role)) {
      throw new ForbiddenException('Viewers cannot upload documents');
    }
  }

  assertCanManage(
    document: ProjectDocumentDocument,
    access: ProjectAccessContext,
  ): void {
    if (access.role === ProjectRole.OWNER) {
      return;
    }
    if (
      access.role === ProjectRole.MEMBER &&
      document.uploadedBy === access.userId
    ) {
      return;
    }
    throw new ForbiddenException(
      'Members can only manage documents they uploaded',
    );
  }

  createRevision(
    document: ProjectDocumentDocument,
    changedBy: string,
  ): DocumentRevision {
    return {
      version: document.version,
      title: document.title,
      originalName: document.originalName,
      mimeType: document.mimeType,
      sizeBytes: document.sizeBytes,
      storageKey: document.storageKey,
      changedBy,
      changedAt: new Date(),
    };
  }

  toResponse(document: ProjectDocumentDocument): DocumentResponse {
    return {
      id: document.id,
      projectId: document.projectId,
      title: document.title,
      description: document.description,
      tags: [...document.tags],
      originalName: document.originalName,
      mimeType: document.mimeType,
      sizeBytes: document.sizeBytes,
      uploadedBy: document.uploadedBy,
      version: document.version,
      history: document.history.map((revision) => ({
        version: revision.version,
        title: revision.title,
        originalName: revision.originalName,
        mimeType: revision.mimeType,
        sizeBytes: revision.sizeBytes,
        changedBy: revision.changedBy,
        changedAt: revision.changedAt,
      })),
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }
}
