import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { Paginated } from '../../../common/interfaces/api-response.interface';
import { idFilter } from '../../../common/utils/id-filter';
import { resolvePage, toPage } from '../../../common/utils/pagination';
import { WorkTaskRepository } from '../../work-shared/work-task.repository';
import { BlockerQueryDto, CreateBlockerDto } from '../dtos/task-blocker.dto';
import { BlockerStatus, TaskBlockerDocument, TaskBlockerEntity } from '../schemas/task-blocker.schema';
import { assertCanReportBlocker, assertCanResolveBlocker } from './task-blocker.rules';

export interface TaskBlockerResponse {
  id: string;
  projectId: string;
  taskId: string;
  title: string;
  description: string | null;
  status: BlockerStatus;
  createdBy: string;
  createdAt: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
  resolution: string | null;
}

type BlockerLean = TaskBlockerEntity & { _id: unknown };

@Injectable()
export class TaskBlockerService {
  constructor(
    @InjectModel(TaskBlockerEntity.name) private readonly blockers: Model<TaskBlockerDocument>,
    private readonly tasks: WorkTaskRepository,
  ) {}

  async create(projectId: string, taskId: string, dto: CreateBlockerDto, access: ProjectAccessContext): Promise<TaskBlockerResponse> {
    const task = await this.tasks.requireActive(projectId, taskId);
    assertCanReportBlocker(task, access);
    const created = await this.blockers.create({
      projectId,
      taskId: task.id,
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      status: BlockerStatus.OPEN,
      createdBy: access.userId,
    });
    return toBlockerResponse(created.toObject());
  }

  async listForTask(projectId: string, taskId: string, query: BlockerQueryDto): Promise<Paginated<TaskBlockerResponse>> {
    await this.tasks.requireActive(projectId, taskId);
    return this.page({ projectId, taskId, ...(query.status ? { status: query.status } : {}) }, query);
  }

  async listForProject(projectId: string, query: BlockerQueryDto): Promise<Paginated<TaskBlockerResponse>> {
    return this.page({ projectId, ...(query.status ? { status: query.status } : {}) }, query);
  }

  async resolve(
    projectId: string,
    taskId: string,
    blockerId: string,
    resolution: string,
    access: ProjectAccessContext,
  ): Promise<TaskBlockerResponse> {
    const task = await this.tasks.requireActive(projectId, taskId);
    const blocker = await this.blockers.findOne({ _id: idFilter(blockerId), projectId, taskId: task.id }).lean();
    if (!blocker) throw new NotFoundException('Blocker was not found on this task');
    assertCanResolveBlocker(task, blocker, access);
    const resolved = await this.blockers
      .findOneAndUpdate(
        { _id: blocker._id, status: BlockerStatus.OPEN },
        {
          $set: {
            status: BlockerStatus.RESOLVED,
            resolvedBy: access.userId,
            resolvedAt: new Date(),
            resolution: resolution.trim(),
          },
        },
        { new: true },
      )
      .lean();
    if (!resolved) throw new ConflictException('Blocker is already resolved');
    return toBlockerResponse(resolved);
  }

  private async page(filter: FilterQuery<TaskBlockerEntity>, query: BlockerQueryDto): Promise<Paginated<TaskBlockerResponse>> {
    const page = resolvePage(query);
    const [documents, total] = await Promise.all([
      this.blockers.find(filter).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit).lean(),
      this.blockers.countDocuments(filter),
    ]);
    return toPage(documents, total, page, toBlockerResponse);
  }
}

export function toBlockerResponse(doc: BlockerLean): TaskBlockerResponse {
  return {
    id: String(doc._id),
    projectId: doc.projectId,
    taskId: doc.taskId,
    title: doc.title,
    description: doc.description ?? null,
    status: doc.status,
    createdBy: doc.createdBy,
    createdAt: new Date(doc.createdAt).toISOString(),
    resolvedBy: doc.resolvedBy ?? null,
    resolvedAt: doc.resolvedAt ? new Date(doc.resolvedAt).toISOString() : null,
    resolution: doc.resolution ?? null,
  };
}
