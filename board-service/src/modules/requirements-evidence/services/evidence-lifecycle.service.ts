import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  EvidenceReviewDecision,
  EvidenceReviewDto,
} from '../dtos/evidence-review.dto';
import { EvidenceUpdateDto } from '../dtos/evidence-update.dto';
import {
  ProjectAccessContext,
  ProjectRole,
} from '../../../common/access/project-access.types';
import {
  EvidenceStatus,
  EvidenceType,
} from '../schemas/evidence.schema';
import { EvidenceStorageService } from './evidence-storage.service';
import {
  EvidenceRecordService,
  EvidenceResponse,
} from './evidence-record.service';

@Injectable()
export class EvidenceLifecycleService {
  constructor(
    private readonly evidenceRecordService: EvidenceRecordService,
    private readonly storageService: EvidenceStorageService,
  ) {}

  async update(
    projectId: string,
    evidenceId: string,
    dto: EvidenceUpdateDto,
    file: Express.Multer.File | undefined,
    access: ProjectAccessContext,
  ): Promise<EvidenceResponse> {
    this.evidenceRecordService.assertOwnerOrMember(access);
    if (file && dto.url) {
      throw new BadRequestException(
        'Provide either a file or a link, not both',
      );
    }

    const evidence = await this.evidenceRecordService.getEvidence(
      projectId,
      evidenceId,
    );
    this.evidenceRecordService.assertCreator(evidence, access);
    this.evidenceRecordService.assertEditable(evidence);
    if (
      dto.title === undefined &&
      dto.description === undefined &&
      dto.url === undefined &&
      !file
    ) {
      throw new BadRequestException('No evidence fields were provided');
    }

    const savedFile = file ? await this.storageService.save(file) : undefined;
    evidence.history.push(
      this.evidenceRecordService.createRevision(evidence, access.userId),
    );
    if (dto.title !== undefined) evidence.title = dto.title.trim();
    if (dto.description !== undefined) evidence.description = dto.description;

    if (savedFile) {
      this.evidenceRecordService.setFile(evidence, savedFile);
    } else if (dto.url !== undefined) {
      evidence.type = EvidenceType.LINK;
      evidence.url = dto.url;
      evidence.storageKey = null;
      evidence.originalName = null;
      evidence.mimeType = null;
      evidence.sizeBytes = null;
      evidence.documentId = null;
      evidence.documentVersion = null;
    }

    evidence.version += 1;
    evidence.status = EvidenceStatus.SUBMITTED;
    evidence.reviewComment = null;
    evidence.reviewedBy = null;
    evidence.reviewedAt = null;

    try {
      await evidence.save();
    } catch (error: unknown) {
      if (savedFile) {
        await this.storageService.remove(savedFile.storageKey);
      }
      throw error;
    }
    return this.evidenceRecordService.toResponse(evidence);
  }

  async withdraw(
    projectId: string,
    evidenceId: string,
    access: ProjectAccessContext,
  ): Promise<EvidenceResponse> {
    this.evidenceRecordService.assertOwnerOrMember(access);
    const evidence = await this.evidenceRecordService.getEvidence(
      projectId,
      evidenceId,
    );
    this.evidenceRecordService.assertCreator(evidence, access);
    if (
      evidence.status !== EvidenceStatus.SUBMITTED &&
      evidence.status !== EvidenceStatus.NEEDS_SUPPLEMENT
    ) {
      throw new ConflictException(
        'Only submitted evidence can be withdrawn',
      );
    }
    evidence.status = EvidenceStatus.WITHDRAWN;
    await evidence.save();
    return this.evidenceRecordService.toResponse(evidence);
  }

  async review(
    projectId: string,
    evidenceId: string,
    dto: EvidenceReviewDto,
    access: ProjectAccessContext,
  ): Promise<EvidenceResponse> {
    this.evidenceRecordService.assertOwnerOrMember(access);
    if (access.role !== ProjectRole.OWNER) {
      throw new ForbiddenException('Only a project Owner can review evidence');
    }
    if (
      dto.decision === EvidenceReviewDecision.NEEDS_SUPPLEMENT &&
      !dto.comment?.trim()
    ) {
      throw new BadRequestException(
        'A comment is required when requesting supplementary evidence',
      );
    }

    const evidence = await this.evidenceRecordService.getEvidence(
      projectId,
      evidenceId,
    );
    if (evidence.status !== EvidenceStatus.SUBMITTED) {
      throw new ConflictException(
        'Only submitted evidence can be reviewed',
      );
    }

    evidence.status =
      dto.decision === EvidenceReviewDecision.APPROVED
        ? EvidenceStatus.APPROVED
        : EvidenceStatus.NEEDS_SUPPLEMENT;
    evidence.reviewComment = dto.comment?.trim() || null;
    evidence.reviewedBy = access.userId;
    evidence.reviewedAt = new Date();
    await evidence.save();
    return this.evidenceRecordService.toResponse(evidence);
  }
}
