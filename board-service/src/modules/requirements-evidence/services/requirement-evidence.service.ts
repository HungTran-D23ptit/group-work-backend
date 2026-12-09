import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { idToString } from '../../../common/utils/id-filter';
import { TaskStore } from '../../tasks/task-store.service';
import { RequirementAcceptanceDto } from '../dtos/requirement-acceptance.dto';
import { RequirementEvidenceLinkDto } from '../dtos/requirement-evidence-link.dto';
import {
  ProjectAccessContext,
  ProjectRole,
} from '../../../common/access/project-access.types';
import { RequirementEvidenceLinkEntity } from '../schemas/requirement-evidence-link.schema';
import { EvidenceRecordService } from './evidence-record.service';
import { ProjectResourceService } from './project-resource.service';

@Injectable()
export class RequirementEvidenceService {
  constructor(
    @InjectModel(RequirementEvidenceLinkEntity.name)
    private readonly linkModel: Model<RequirementEvidenceLinkEntity>,
    private readonly projectResourceService: ProjectResourceService,
    private readonly evidenceRecordService: EvidenceRecordService,
    private readonly store: TaskStore,
  ) {}

  async linkRequirementTaskEvidence(
    projectId: string,
    requirementId: string,
    dto: RequirementEvidenceLinkDto,
    access: ProjectAccessContext,
  ): Promise<{
    id: string;
    projectId: string;
    requirementId: string;
    taskId: string;
    evidenceId: string;
  }> {
    this.evidenceRecordService.assertOwnerOrMember(access);
    try {
      return await this.store.transaction(projectId, async (session) => {
        await this.projectResourceService.assertRequirementInProject(projectId, requirementId, session);
        const task = await this.store.get(projectId, dto.taskId, session);
        const taskId = idToString(task._id);
        const evidence = await this.evidenceRecordService.getEvidence(projectId, dto.evidenceId, session);
        if (evidence.taskId && evidence.taskId !== taskId) {
          throw new BadRequestException('Evidence is already attached to a different task');
        }
        if (evidence.requirementIds.length && !evidence.requirementIds.includes(requirementId)) {
          throw new BadRequestException('Evidence is already attached to a different requirement');
        }
        const [link] = await this.linkModel.create([{
          projectId, requirementId, taskId, evidenceId: evidence.id, createdBy: access.userId,
        }], { session });
        evidence.taskId = taskId;
        if (!evidence.requirementIds.includes(requirementId)) evidence.requirementIds.push(requirementId);
        await evidence.save({ session });
        await this.store.change(projectId, task, {
          action: 'REQUIREMENT_LINKED', actorId: access.userId,
          references: { requirementEvidenceLink: { before: null, after: { id: link.id, requirementId, evidenceId: evidence.id } } },
        }, session);
        return { id: link.id, projectId, requirementId, taskId, evidenceId: evidence.id };
      });
    } catch (error: unknown) {
      if (this.evidenceRecordService.isDuplicateKeyError(error)) {
        throw new ConflictException(
          'This requirement, task, and evidence are already linked',
        );
      }
      throw error;
    }
  }

  async findRequirementLinks(
    projectId: string,
    requirementId: string,
  ): Promise<
    Array<{
      id: string;
      projectId: string;
      requirementId: string;
      taskId: string;
      evidenceId: string;
      createdBy: string;
      createdAt: Date;
    }>
  > {
    await this.projectResourceService.assertRequirementInProject(
      projectId,
      requirementId,
    );
    const links = await this.linkModel
      .find({ projectId, requirementId })
      .sort({ createdAt: -1 })
      .exec();
    return links.map((link) => ({
      id: link.id,
      projectId: link.projectId,
      requirementId: link.requirementId,
      taskId: link.taskId,
      evidenceId: link.evidenceId,
      createdBy: link.createdBy,
      createdAt: link.createdAt,
    }));
  }

  async unlinkRequirementEvidence(
    projectId: string,
    requirementId: string,
    linkId: string,
    access: ProjectAccessContext,
  ): Promise<{
    id: string;
    projectId: string;
    requirementId: string;
    taskId: string;
    evidenceId: string;
  }> {
    this.evidenceRecordService.assertOwnerOrMember(access);
    await this.projectResourceService.assertRequirementInProject(
      projectId,
      requirementId,
    );
    const link = await this.linkModel
      .findOne({ _id: linkId, projectId, requirementId })
      .exec();
    if (!link) {
      throw new NotFoundException('Evidence link was not found');
    }
    if (access.role !== ProjectRole.OWNER && link.createdBy !== access.userId) {
      throw new ForbiddenException(
        'Only the Owner or the member who created the link can remove it',
      );
    }
    if (
      await this.projectResourceService.isRequirementAccepted(
        projectId,
        requirementId,
      )
    ) {
      throw new ConflictException(
        'Requirement was already accepted; its evidence links cannot be removed',
      );
    }

    const deleted = await this.linkModel
      .deleteOne({ _id: link._id, projectId, requirementId })
      .exec();
    if (deleted.deletedCount === 0) {
      throw new NotFoundException('Evidence link was not found');
    }

    const stillLinked = await this.linkModel
      .exists({ projectId, requirementId, evidenceId: link.evidenceId })
      .exec();
    if (!stillLinked) {
      const evidence = await this.evidenceRecordService.getEvidence(
        projectId,
        link.evidenceId,
      );
      if (evidence.requirementIds.includes(requirementId)) {
        evidence.requirementIds = evidence.requirementIds.filter(
          (id) => id !== requirementId,
        );
        await evidence.save();
      }
    }

    return {
      id: String(link._id),
      projectId,
      requirementId,
      taskId: link.taskId,
      evidenceId: link.evidenceId,
    };
  }

  async acceptRequirement(
    projectId: string,
    requirementId: string,
    dto: RequirementAcceptanceDto,
    access: ProjectAccessContext,
  ): Promise<{ requirementId: string; status: 'ACCEPTED'; acceptedAt: Date }> {
    // Acceptance follows the dynamic "requirement.manage" permission granted by the Owner.
    const canManage =
      access.role === ProjectRole.OWNER ||
      (access.permissions ?? []).includes('requirement.manage');
    if (!canManage) {
      throw new ForbiddenException(
        'You do not have permission to confirm this requirement',
      );
    }
    await this.projectResourceService.assertRequirementInProject(
      projectId,
      requirementId,
    );
    const acceptedAt = new Date();
    await this.projectResourceService.acceptRequirement(
      projectId,
      requirementId,
      access.userId,
      dto.comment?.trim() || '',
    );
    return { requirementId, status: 'ACCEPTED', acceptedAt };
  }
}
