import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { MongoError } from 'mongodb';
import { ClientSession, Model } from 'mongoose';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import {
  EvidencePolicy,
  WorkspaceClient,
} from '../../../common/clients/workspace.client';
import { idToString } from '../../../common/utils/id-filter';
import { isDoneStatus, TaskRecord } from '../../tasks/task.model';
import { TaskStore } from '../../tasks/task-store.service';
import { EvidenceLinkSubmitDto } from '../dtos/evidence-link-submit.dto';
import { EvidenceSubmitDto } from '../dtos/evidence-submit.dto';
import { EvidenceUpdateDto } from '../dtos/evidence-update.dto';
import {
  EvidenceEntity,
  EvidenceStatus,
  EvidenceType,
} from '../schemas/evidence.schema';
import { RequirementEvidenceLinkEntity } from '../schemas/requirement-evidence-link.schema';
import {
  EvidenceRecordService,
  EvidenceResponse,
} from './evidence-record.service';
import {
  EvidenceStorageService,
  StoredEvidenceFile,
} from './evidence-storage.service';
import { ProjectResourceService } from './project-resource.service';

export interface DocumentEvidenceSource extends StoredEvidenceFile {
  documentId: string;
  documentVersion: number;
}

interface EvidenceSource {
  type: EvidenceType;
  file?: Express.Multer.File;
  url?: string;
  document?: DocumentEvidenceSource;
}

@Injectable()
export class EvidenceSubmissionService {
  constructor(
    @InjectModel(EvidenceEntity.name)
    private readonly evidenceModel: Model<EvidenceEntity>,
    @InjectModel(RequirementEvidenceLinkEntity.name)
    private readonly linkModel: Model<RequirementEvidenceLinkEntity>,
    private readonly workspaceClient: WorkspaceClient,
    private readonly projectResourceService: ProjectResourceService,
    private readonly storageService: EvidenceStorageService,
    private readonly evidenceRecordService: EvidenceRecordService,
    private readonly store: TaskStore,
  ) {}

  async submitFile(
    projectId: string,
    dto: EvidenceSubmitDto,
    file: Express.Multer.File,
    access: ProjectAccessContext,
  ) {
    this.evidenceRecordService.assertOwnerOrMember(access);
    if (!file) throw new BadRequestException('A file is required');
    return this.createEvidence(projectId, dto, access, {
      type: EvidenceType.FILE,
      file,
    });
  }

  async submitLink(
    projectId: string,
    dto: EvidenceLinkSubmitDto,
    access: ProjectAccessContext,
  ) {
    this.evidenceRecordService.assertOwnerOrMember(access);
    return this.createEvidence(projectId, dto, access, {
      type: EvidenceType.LINK,
      url: dto.url,
    });
  }

  async submitDocument(
    projectId: string,
    dto: EvidenceSubmitDto,
    document: DocumentEvidenceSource,
    access: ProjectAccessContext,
  ) {
    this.evidenceRecordService.assertOwnerOrMember(access);
    return this.createEvidence(projectId, dto, access, {
      type: EvidenceType.FILE,
      document,
    });
  }

  async replace(
    projectId: string,
    evidenceId: string,
    dto: EvidenceUpdateDto,
    file: Express.Multer.File | undefined,
    access: ProjectAccessContext,
  ): Promise<EvidenceResponse> {
    this.evidenceRecordService.assertOwnerOrMember(access);
    if (file && dto.url)
      throw new BadRequestException(
        'Provide either a file or a link, not both',
      );
    if (!file && !dto.url)
      throw new BadRequestException('A replacement file or link is required');

    const policy = await this.workspaceClient.getEvidencePolicy(
      projectId,
      access.authorization,
    );
    const savedFile = file ? await this.storageService.save(file) : undefined;
    try {
      return await this.store.transaction(projectId, async (session) => {
        const original = await this.evidenceRecordService.getEvidence(
          projectId,
          evidenceId,
          session,
        );
        this.evidenceRecordService.assertCreator(original, access);
        if (original.status !== EvidenceStatus.APPROVED) {
          throw new ConflictException('Only approved evidence can be replaced');
        }
        const task = original.taskId
          ? await this.store.get(projectId, original.taskId, session)
          : null;
        if (task) this.assertSubmissionPolicy(task, policy);
        for (const requirementId of original.requirementIds) {
          await this.projectResourceService.assertRequirementInProject(
            projectId,
            requirementId,
            session,
          );
        }
        const [replacement] = await this.evidenceModel.create(
          [
            {
              projectId,
              taskId: original.taskId,
              requirementIds: original.requirementIds,
              title: dto.title?.trim() || original.title,
              description: dto.description ?? original.description,
              type: savedFile ? EvidenceType.FILE : EvidenceType.LINK,
              url: savedFile ? null : dto.url,
              storageKey: savedFile?.storageKey ?? null,
              originalName: savedFile?.originalName ?? null,
              mimeType: savedFile?.mimeType ?? null,
              sizeBytes: savedFile?.sizeBytes ?? null,
              createdBy: access.userId,
              status: EvidenceStatus.SUBMITTED,
              replacementOf: original.id,
              version: 1,
              history: [],
            },
          ],
          { session },
        );
        await this.createLinks(
          projectId,
          original.requirementIds,
          original.taskId,
          replacement.id,
          access.userId,
          session,
        );
        original.status = EvidenceStatus.REPLACED;
        original.replacedBy = replacement.id;
        await original.save({ session });
        if (task) {
          await this.store.change(
            projectId,
            task,
            {
              action: 'EVIDENCE_REPLACED',
              actorId: access.userId,
              references: {
                evidenceId: { before: original.id, after: replacement.id },
              },
            },
            session,
          );
        }
        return this.evidenceRecordService.toResponse(replacement);
      });
    } catch (error) {
      await this.cleanupFile(savedFile, error);
      throw error;
    }
  }

  private async createEvidence(
    projectId: string,
    dto: EvidenceSubmitDto,
    access: ProjectAccessContext,
    source: EvidenceSource,
  ): Promise<EvidenceResponse> {
    const policy = await this.workspaceClient.getEvidencePolicy(
      projectId,
      access.authorization,
    );
    const requirementIds = dto.requirementIds ?? [];
    const savedFile = source.file
      ? await this.storageService.save(source.file)
      : undefined;
    const storedFile = savedFile ?? source.document;
    try {
      return await this.store.transaction(projectId, async (session) => {
        const task = dto.taskId
          ? await this.store.get(projectId, dto.taskId, session)
          : null;
        const taskId = task ? idToString(task._id) : null;
        if (task) this.assertSubmissionPolicy(task, policy);
        for (const requirementId of requirementIds) {
          await this.projectResourceService.assertRequirementInProject(
            projectId,
            requirementId,
            session,
          );
        }
        const [evidence] = await this.evidenceModel.create(
          [
            {
              projectId,
              taskId,
              requirementIds,
              title: dto.title.trim(),
              description: dto.description ?? '',
              type: source.type,
              url: source.url ?? null,
              storageKey: storedFile?.storageKey ?? null,
              originalName: storedFile?.originalName ?? null,
              mimeType: storedFile?.mimeType ?? null,
              sizeBytes: storedFile?.sizeBytes ?? null,
              documentId: source.document?.documentId ?? null,
              documentVersion: source.document?.documentVersion ?? null,
              createdBy: access.userId,
              status: EvidenceStatus.SUBMITTED,
              version: 1,
              history: [],
            },
          ],
          { session },
        );
        await this.createLinks(
          projectId,
          requirementIds,
          taskId,
          evidence.id,
          access.userId,
          session,
        );
        if (task) {
          await this.store.change(
            projectId,
            task,
            {
              action: 'EVIDENCE_ATTACHED',
              actorId: access.userId,
              references: {
                evidence: {
                  before: null,
                  after: { id: evidence.id, requirementIds },
                },
              },
            },
            session,
          );
        }
        return this.evidenceRecordService.toResponse(evidence);
      });
    } catch (error) {
      await this.cleanupFile(savedFile, error);
      if (this.evidenceRecordService.isDuplicateKeyError(error)) {
        throw new ConflictException(
          'This requirement, task, and evidence are already linked',
        );
      }
      throw error;
    }
  }

  private async createLinks(
    projectId: string,
    requirementIds: string[],
    taskId: string | null,
    evidenceId: string,
    createdBy: string,
    session: ClientSession,
  ): Promise<void> {
    if (!taskId || !requirementIds.length) return;
    await this.linkModel.insertMany(
      requirementIds.map((requirementId) => ({
        projectId,
        requirementId,
        taskId,
        evidenceId,
        createdBy,
      })),
      { ordered: true, session },
    );
  }

  private assertSubmissionPolicy(
    task: TaskRecord,
    policy: EvidencePolicy,
  ): void {
    if (!isDoneStatus(task.status)) return;
    if (policy.mode === 'BEFORE_APPROVAL') {
      throw new ConflictException(
        'Evidence must be submitted before task approval',
      );
    }
    if (policy.mode === 'SUPPLEMENT_AFTER_APPROVAL') {
      const approvedAt = task.approvedAt ?? task.completedAt;
      if (!approvedAt)
        throw new ServiceUnavailableException(
          'Completed task is missing its approval timestamp',
        );
      const deadline =
        approvedAt.getTime() +
        (policy.supplementDeadlineHours ?? 0) * 60 * 60 * 1000;
      if (Date.now() > deadline)
        throw new GoneException(
          'The supplementary evidence deadline has passed',
        );
    }
  }

  private async cleanupFile(
    file: StoredEvidenceFile | undefined,
    error: unknown,
  ): Promise<void> {
    if (!file) return;
    const cause =
      error instanceof Error && 'cause' in error ? error.cause : undefined;
    if (
      [error, cause].some(
        (item) =>
          item instanceof MongoError &&
          item.hasErrorLabel('UnknownTransactionCommitResult'),
      )
    )
      return;
    await this.storageService.remove(file.storageKey);
  }
}
