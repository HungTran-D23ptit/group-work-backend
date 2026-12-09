import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { Paginated } from '../../../common/interfaces/api-response.interface';
import { idFilter } from '../../../common/utils/id-filter';
import { resolvePage, toPage } from '../../../common/utils/pagination';
import { WorkTaskRepository } from '../../work-shared/work-task.repository';
import { CreateExtensionRequestDto, DecideExtensionDto, ExtensionQueryDto } from '../dtos/extension-request.dto';
import {
  ExtensionDecision,
  ExtensionRequestDocument,
  ExtensionRequestEntity,
  ExtensionStatus,
} from '../schemas/extension-request.schema';
import { assertCanCancelExtension, assertCanDecideExtension, assertCanRequestExtension } from './task-extension.rules';

export interface ExtensionRequestResponse {
  id: string;
  projectId: string;
  taskId: string;
  requestedBy: string;
  currentDueDate: string | null;
  requestedDueDate: string;
  reason: string;
  status: ExtensionStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  createdAt: string;
}

type ExtensionLean = ExtensionRequestEntity & { _id: unknown };

export const DUE_DATE_CHANGED_REASON = 'Task due date changed after this request was made; please submit a new request';

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

@Injectable()
export class TaskExtensionService {
  constructor(
    @InjectModel(ExtensionRequestEntity.name) private readonly requests: Model<ExtensionRequestDocument>,
    private readonly tasks: WorkTaskRepository,
  ) {}

  async create(
    projectId: string,
    taskId: string,
    dto: CreateExtensionRequestDto,
    access: ProjectAccessContext,
  ): Promise<ExtensionRequestResponse> {
    const task = await this.tasks.requireActive(projectId, taskId);
    const requestedDueDate = new Date(dto.requestedDueDate);
    assertCanRequestExtension(task, access, requestedDueDate, new Date());
    try {
      const created = await this.requests.create({
        projectId,
        taskId: task.id,
        requestedBy: access.userId,
        currentDueDate: task.dueDate,
        requestedDueDate,
        reason: dto.reason.trim(),
        status: ExtensionStatus.PENDING,
      });
      return toExtensionResponse(created.toObject());
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ConflictException('This task already has a pending extension request');
      }
      throw error;
    }
  }

  async listForTask(projectId: string, taskId: string, query: ExtensionQueryDto): Promise<Paginated<ExtensionRequestResponse>> {
    await this.tasks.requireActive(projectId, taskId);
    return this.page({ projectId, taskId, ...(query.status ? { status: query.status } : {}) }, query);
  }

  async listForProject(projectId: string, query: ExtensionQueryDto): Promise<Paginated<ExtensionRequestResponse>> {
    return this.page({ projectId, ...(query.status ? { status: query.status } : {}) }, query);
  }

  async decide(
    projectId: string,
    taskId: string,
    requestId: string,
    dto: DecideExtensionDto,
    access: ProjectAccessContext,
  ): Promise<ExtensionRequestResponse> {
    const request = await this.findRequest(projectId, taskId, requestId);
    assertCanDecideExtension(request, access, dto.decision, dto.reason);
    const decidedAt = new Date();
    const status = dto.decision === ExtensionDecision.APPROVED ? ExtensionStatus.APPROVED : ExtensionStatus.REJECTED;

    const decided = await this.requests
      .findOneAndUpdate(
        { _id: request._id, status: ExtensionStatus.PENDING },
        { $set: { status, decidedBy: access.userId, decidedAt, decisionReason: dto.reason?.trim() || null } },
        { new: true },
      )
      .lean();
    if (!decided) throw new ConflictException('Extension request was already decided or cancelled');
    if (status === ExtensionStatus.REJECTED) return toExtensionResponse(decided);

    const changed = await this.tasks.changeDueDate(projectId, taskId, request.currentDueDate ?? null, {
      previousDueDate: request.currentDueDate ?? null,
      newDueDate: request.requestedDueDate,
      changedAt: decidedAt,
      changedBy: access.userId,
      reason: request.reason,
      source: 'EXTENSION_REQUEST',
      extensionRequestId: String(request._id),
    });
    if (!changed) {
      await this.requests.updateOne(
        { _id: request._id, status: ExtensionStatus.APPROVED },
        { $set: { status: ExtensionStatus.CANCELLED, decisionReason: DUE_DATE_CHANGED_REASON } },
      );
      throw new ConflictException(DUE_DATE_CHANGED_REASON);
    }
    return toExtensionResponse(decided);
  }

  async cancel(projectId: string, taskId: string, requestId: string, access: ProjectAccessContext): Promise<ExtensionRequestResponse> {
    const request = await this.findRequest(projectId, taskId, requestId);
    assertCanCancelExtension(request, access);
    const cancelled = await this.requests
      .findOneAndUpdate(
        { _id: request._id, status: ExtensionStatus.PENDING },
        { $set: { status: ExtensionStatus.CANCELLED, decidedAt: new Date() } },
        { new: true },
      )
      .lean();
    if (!cancelled) throw new ConflictException('Only pending extension requests can be cancelled');
    return toExtensionResponse(cancelled);
  }

  private async findRequest(projectId: string, taskId: string, requestId: string): Promise<ExtensionLean> {
    const request = await this.requests.findOne({ _id: idFilter(requestId), projectId, taskId }).lean();
    if (!request) throw new NotFoundException('Extension request was not found on this task');
    return request;
  }

  private async page(filter: FilterQuery<ExtensionRequestEntity>, query: ExtensionQueryDto): Promise<Paginated<ExtensionRequestResponse>> {
    const page = resolvePage(query);
    const [documents, total] = await Promise.all([
      this.requests.find(filter).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit).lean(),
      this.requests.countDocuments(filter),
    ]);
    return toPage(documents, total, page, toExtensionResponse);
  }
}

export function toExtensionResponse(doc: ExtensionLean): ExtensionRequestResponse {
  const iso = (value: Date | null | undefined) => (value ? new Date(value).toISOString() : null);
  return {
    id: String(doc._id),
    projectId: doc.projectId,
    taskId: doc.taskId,
    requestedBy: doc.requestedBy,
    currentDueDate: iso(doc.currentDueDate),
    requestedDueDate: new Date(doc.requestedDueDate).toISOString(),
    reason: doc.reason,
    status: doc.status,
    decidedBy: doc.decidedBy ?? null,
    decidedAt: iso(doc.decidedAt),
    decisionReason: doc.decisionReason ?? null,
    createdAt: new Date(doc.createdAt).toISOString(),
  };
}
