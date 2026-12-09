import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import {
  ProjectAccessContext,
  ProjectRole,
} from '../../../common/access/project-access.types';
import {
  EvidenceDocument,
  EvidenceEntity,
  EvidenceRevision,
  EvidenceStatus,
  EvidenceType,
} from '../schemas/evidence.schema';
import { StoredEvidenceFile } from './evidence-storage.service';

export type EvidenceResponse = Omit<
  EvidenceEntity,
  'storageKey' | 'history'
> & {
  id: string;
  history: Array<Omit<EvidenceRevision, 'storageKey'>>;
};

export const ACTIVE_EVIDENCE_STATUSES: ReadonlyArray<EvidenceStatus> = [
  EvidenceStatus.SUBMITTED,
  EvidenceStatus.NEEDS_SUPPLEMENT,
  EvidenceStatus.APPROVED,
];

@Injectable()
export class EvidenceRecordService {
  constructor(
    @InjectModel(EvidenceEntity.name)
    private readonly evidenceModel: Model<EvidenceEntity>,
  ) {}

  async getEvidence(
    projectId: string,
    evidenceId: string,
    session?: ClientSession,
  ): Promise<EvidenceDocument> {
    const evidence = await this.evidenceModel
      .findOne({ _id: evidenceId, projectId }, null, { session })
      .exec();
    if (!evidence) {
      throw new NotFoundException('Evidence was not found in this project');
    }
    return evidence;
  }

  async findByIds(
    projectId: string,
    evidenceIds: string[],
    session?: ClientSession,
  ): Promise<EvidenceDocument[]> {
    if (evidenceIds.length === 0) {
      return [];
    }
    return this.evidenceModel
      .find({ projectId, _id: { $in: evidenceIds } }, null, { session })
      .exec();
  }

  async findByDocument(
    projectId: string,
    documentId: string,
  ): Promise<EvidenceDocument[]> {
    return this.evidenceModel
      .find({ projectId, documentId })
      .sort({ createdAt: -1, _id: -1 })
      .exec();
  }

  async countDocumentReferences(
    projectId: string,
    documentId: string,
    statuses?: ReadonlyArray<EvidenceStatus>,
  ): Promise<number> {
    return this.evidenceModel
      .countDocuments({
        projectId,
        documentId,
        ...(statuses ? { status: { $in: statuses } } : {}),
      })
      .exec();
  }

  assertCreator(
    evidence: EvidenceDocument,
    access: ProjectAccessContext,
  ): void {
    if (evidence.createdBy !== access.userId) {
      throw new ForbiddenException(
        'Only the evidence creator can perform this action',
      );
    }
  }

  assertOwnerOrMember(access: ProjectAccessContext): void {
    if (
      access.role !== ProjectRole.OWNER &&
      access.role !== ProjectRole.MEMBER
    ) {
      throw new ForbiddenException(
        'Only a project Owner or Member can perform this action',
      );
    }
  }

  assertEditable(evidence: EvidenceDocument): void {
    if (
      evidence.status !== EvidenceStatus.SUBMITTED &&
      evidence.status !== EvidenceStatus.NEEDS_SUPPLEMENT
    ) {
      throw new ConflictException(
        'Evidence in its current state cannot be edited; create a replacement if it was approved',
      );
    }
  }

  setFile(evidence: EvidenceDocument, file: StoredEvidenceFile): void {
    evidence.type = EvidenceType.FILE;
    evidence.url = null;
    evidence.storageKey = file.storageKey;
    evidence.originalName = file.originalName;
    evidence.mimeType = file.mimeType;
    evidence.sizeBytes = file.sizeBytes;
    evidence.documentId = null;
    evidence.documentVersion = null;
  }

  createRevision(
    evidence: EvidenceDocument,
    changedBy: string,
  ): EvidenceRevision {
    return {
      version: evidence.version,
      title: evidence.title,
      description: evidence.description,
      type: evidence.type,
      url: evidence.url,
      storageKey: evidence.storageKey,
      originalName: evidence.originalName,
      mimeType: evidence.mimeType,
      sizeBytes: evidence.sizeBytes,
      changedBy,
      changedAt: new Date(),
    };
  }

  toResponse(evidence: EvidenceDocument): EvidenceResponse {
    return {
      id: evidence.id,
      projectId: evidence.projectId,
      taskId: evidence.taskId,
      requirementIds: evidence.requirementIds,
      title: evidence.title,
      description: evidence.description,
      type: evidence.type,
      url: evidence.url,
      originalName: evidence.originalName,
      mimeType: evidence.mimeType,
      sizeBytes: evidence.sizeBytes,
      documentId: evidence.documentId ?? null,
      documentVersion: evidence.documentVersion ?? null,
      createdBy: evidence.createdBy,
      status: evidence.status,
      reviewComment: evidence.reviewComment,
      reviewedBy: evidence.reviewedBy,
      reviewedAt: evidence.reviewedAt,
      replacementOf: evidence.replacementOf,
      replacedBy: evidence.replacedBy,
      version: evidence.version,
      history: evidence.history.map((revision) => ({
        version: revision.version,
        title: revision.title,
        description: revision.description,
        type: revision.type,
        url: revision.url,
        originalName: revision.originalName,
        mimeType: revision.mimeType,
        sizeBytes: revision.sizeBytes,
        changedBy: revision.changedBy,
        changedAt: revision.changedAt,
      })),
      createdAt: evidence.createdAt,
      updatedAt: evidence.updatedAt,
    };
  }

  isDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    );
  }
}
