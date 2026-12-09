import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, FilterQuery, Model } from 'mongoose';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { Paginated } from '../../../common/interfaces/api-response.interface';
import { idFilter } from '../../../common/utils/id-filter';
import { escapeRegex, resolvePage, toPage } from '../../../common/utils/pagination';
import { CreateRequirementDto, RequirementQueryDto, UpdateRequirementDto } from '../dtos/requirement.dto';
import { RequirementDocument, RequirementEntity, RequirementPriority } from '../schemas/requirement.schema';
import {
  assertCanDeleteRequirement,
  assertCanEditRequirement,
  formatRequirementCode,
  isAccepted,
} from './requirement.rules';

export interface RequirementResponse {
  id: string;
  projectId: string;
  code: string;
  title: string;
  description: string | null;
  priority: RequirementPriority;
  accepted: boolean;
  acceptance: RequirementEntity['acceptance'];
  evidenceLinkCount: number;
  linkedTaskCount: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

type RequirementLean = RequirementEntity & { _id: unknown };

interface LinkStats {
  evidenceLinkCount: number;
  linkedTaskCount: number;
}

@Injectable()
export class RequirementService {
  constructor(
    @InjectModel(RequirementEntity.name) private readonly requirements: Model<RequirementDocument>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async create(projectId: string, dto: CreateRequirementDto, access: ProjectAccessContext): Promise<RequirementResponse> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = formatRequirementCode(await this.nextSequence(projectId));
      try {
        const created = await this.requirements.create({
          projectId,
          code,
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          priority: dto.priority ?? 'NONE',
          acceptance: null,
          createdBy: access.userId,
        });
        return toRequirementResponse(created.toObject(), { evidenceLinkCount: 0, linkedTaskCount: 0 });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    }
    throw new ConflictException('Could not allocate a requirement code, please retry');
  }

  async list(projectId: string, query: RequirementQueryDto): Promise<Paginated<RequirementResponse>> {
    const page = resolvePage(query);
    const filter: FilterQuery<RequirementEntity> = { projectId, deletedAt: null };
    if (query.priority) filter.priority = query.priority;
    if (query.q?.trim()) {
      const pattern = new RegExp(escapeRegex(query.q.trim()), 'i');
      filter.$or = [{ code: pattern }, { title: pattern }];
    }
    const [documents, total] = await Promise.all([
      this.requirements.find(filter).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit).lean(),
      this.requirements.countDocuments(filter),
    ]);
    const stats = await this.linkStats(projectId, documents.map((d) => String(d._id)));
    return toPage(documents, total, page, (doc) => toRequirementResponse(doc, stats.get(String(doc._id))));
  }

  async get(projectId: string, requirementId: string): Promise<RequirementResponse> {
    const requirement = await this.findActive(projectId, requirementId);
    const stats = await this.linkStats(projectId, [String(requirement._id)]);
    return toRequirementResponse(requirement, stats.get(String(requirement._id)));
  }

  async update(
    projectId: string,
    requirementId: string,
    dto: UpdateRequirementDto,
    access: ProjectAccessContext,
  ): Promise<RequirementResponse> {
    const requirement = await this.findActive(projectId, requirementId);
    const changes: Record<string, unknown> = {};
    if (dto.title !== undefined) changes.title = dto.title.trim();
    if (dto.description !== undefined) changes.description = dto.description.trim() || null;
    if (dto.priority !== undefined) changes.priority = dto.priority;
    assertCanEditRequirement(requirement, changes);
    const updated = await this.requirements
      .findOneAndUpdate(
        { _id: requirement._id, deletedAt: null, 'acceptance.status': { $ne: 'ACCEPTED' } },
        { $set: { ...changes, updatedBy: access.userId } },
        { new: true },
      )
      .lean();
    if (!updated) throw new ConflictException('Requirement was accepted or deleted in the meantime');
    const stats = await this.linkStats(projectId, [String(updated._id)]);
    return toRequirementResponse(updated, stats.get(String(updated._id)));
  }

  async remove(projectId: string, requirementId: string, access: ProjectAccessContext): Promise<RequirementResponse> {
    const requirement = await this.findActive(projectId, requirementId);
    const stats = (await this.linkStats(projectId, [String(requirement._id)])).get(String(requirement._id));
    assertCanDeleteRequirement(stats?.evidenceLinkCount ?? 0);
    const deleted = await this.requirements
      .findOneAndUpdate(
        { _id: requirement._id, deletedAt: null },
        { $set: { deletedAt: new Date(), deletedBy: access.userId } },
        { new: true },
      )
      .lean();
    if (!deleted) throw new NotFoundException('Requirement was not found in this project');
    return toRequirementResponse(deleted, stats);
  }

  private async findActive(projectId: string, requirementId: string): Promise<RequirementLean> {
    const requirement = await this.requirements
      .findOne({ _id: idFilter(requirementId), projectId, deletedAt: null })
      .lean();
    if (!requirement) throw new NotFoundException('Requirement was not found in this project');
    return requirement;
  }

  private async nextSequence(projectId: string): Promise<number> {
    const counter = await this.connection
      .collection<{ _id: string; seq: number }>('requirement_counters')
      .findOneAndUpdate({ _id: projectId }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
    return counter?.seq ?? 1;
  }

  private async linkStats(projectId: string, requirementIds: string[]): Promise<Map<string, LinkStats>> {
    const result = new Map<string, LinkStats>();
    if (!requirementIds.length) return result;
    const rows = await this.connection
      .collection('requirement_evidence_links')
      .aggregate<{ _id: string; evidenceLinkCount: number; taskIds: string[] }>([
        { $match: { projectId, requirementId: { $in: requirementIds } } },
        { $group: { _id: '$requirementId', evidenceLinkCount: { $sum: 1 }, taskIds: { $addToSet: '$taskId' } } },
      ])
      .toArray();
    for (const row of rows) {
      result.set(String(row._id), { evidenceLinkCount: row.evidenceLinkCount, linkedTaskCount: row.taskIds.length });
    }
    return result;
  }
}

export function toRequirementResponse(doc: RequirementLean, stats?: LinkStats): RequirementResponse {
  return {
    id: String(doc._id),
    projectId: doc.projectId,
    code: doc.code,
    title: doc.title,
    description: doc.description ?? null,
    priority: doc.priority ?? 'NONE',
    accepted: isAccepted(doc.acceptance),
    acceptance: doc.acceptance ?? null,
    evidenceLinkCount: stats?.evidenceLinkCount ?? 0,
    linkedTaskCount: stats?.linkedTaskCount ?? 0,
    createdBy: doc.createdBy,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}
