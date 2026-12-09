import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { MongoServerError, ObjectId } from 'mongodb';
import { ProjectAccessContext } from '../../common/access/project-access.types';
import { canonicalId } from '../../common/utils/id-filter';
import { resolvePage, toPage } from '../../common/utils/pagination';
import { TaskPageDto } from '../tasks/task.dto';
import { taskVersion } from '../tasks/task.model';
import { assertTaskEditor, assertTaskWriter } from '../tasks/task-permissions';
import { TaskStore } from '../tasks/task-store.service';
import { CreateLabelDto, SetTaskLabelsDto, UpdateLabelDto } from './label.dto';

interface ProjectLabel {
  _id: ObjectId;
  projectId: string;
  name: string;
  normalizedName: string;
  color: string;
  createdBy: string;
  createdAt: Date;
  updatedBy: string;
  updatedAt: Date;
}

@Injectable()
export class LabelsService implements OnModuleInit {
  constructor(private readonly store: TaskStore) {}

  private get labels() {
    return this.store.database.collection<ProjectLabel>('project_labels');
  }

  async onModuleInit() {
    await this.labels.createIndex({ projectId: 1, normalizedName: 1 }, { unique: true });
  }

  async list(projectId: string, query: TaskPageDto) {
    const filter = { projectId: canonicalId(projectId) };
    const page = resolvePage(query);
    const [labels, total] = await Promise.all([
      this.labels.find(filter).sort({ normalizedName: 1 }).skip(page.skip).limit(page.limit).toArray(),
      this.labels.countDocuments(filter),
    ]);
    return toPage(labels, total, page, this.toResponse);
  }

  async create(projectId: string, dto: CreateLabelDto, access: ProjectAccessContext) {
    const now = new Date();
    const label: ProjectLabel = {
      _id: new ObjectId(),
      projectId: canonicalId(projectId),
      ...this.normalizeName(dto.name),
      color: dto.color?.toUpperCase() ?? '#3B82F6',
      createdBy: access.userId,
      createdAt: now,
      updatedBy: access.userId,
      updatedAt: now,
    };
    try {
      await this.labels.insertOne(label);
    } catch (error) {
      this.throwWriteError(error);
    }
    return this.toResponse(label);
  }

  async update(
    projectId: string,
    labelId: string,
    dto: UpdateLabelDto,
    access: ProjectAccessContext,
  ) {
    if (dto.name === undefined && dto.color === undefined) {
      throw new BadRequestException('Provide a name or color');
    }
    const filter = { projectId: canonicalId(projectId), _id: this.labelId(labelId) };
    const fields = {
      ...(dto.name !== undefined && this.normalizeName(dto.name)),
      ...(dto.color !== undefined && { color: dto.color.toUpperCase() }),
      updatedBy: access.userId,
      updatedAt: new Date(),
    };
    try {
      const label = await this.labels.findOneAndUpdate(
        filter,
        { $set: fields },
        { returnDocument: 'after' },
      );
      if (!label) throw new NotFoundException('Label was not found in this project');
      return this.toResponse(label);
    } catch (error) {
      this.throwWriteError(error);
    }
  }

  async remove(projectId: string, labelId: string, access: ProjectAccessContext) {
    const labelObjectId = this.labelId(labelId);
    const labelFilter = { projectId: canonicalId(projectId), _id: labelObjectId };
    await this.store.transaction(projectId, async (session) => {
      const { deletedCount } = await this.labels.deleteOne(labelFilter, { session });
      if (!deletedCount) throw new NotFoundException('Label was not found in this project');
      await this.store.detachLabel(projectId, labelObjectId.toHexString(), access.userId, session);
    });
  }

  async setTaskLabels(
    projectId: string,
    taskId: string,
    dto: SetTaskLabelsDto,
    access: ProjectAccessContext,
  ) {
    assertTaskWriter(access);
    const labelIds = [...new Set(dto.labelIds.map(canonicalId))];
    return this.store.transaction(projectId, async (session) => {
      const task = await this.store.get(projectId, taskId, session);
      assertTaskEditor(task, access);
      this.store.assertVersion(task, dto.version);
      if (labelIds.length) {
        const found = await this.labels.countDocuments({
          projectId: canonicalId(projectId),
          _id: { $in: labelIds.map((id) => new ObjectId(id)) },
        }, { session });
        if (found !== labelIds.length) throw new NotFoundException('A label was not found in this project');
      }
      const current = task.labelIds ?? [];
      if (current.length === labelIds.length && labelIds.every((id) => current.includes(id))) {
        return { labelIds: current, version: taskVersion(task) };
      }
      const updated = await this.store.change(projectId, task, {
        action: 'LABELS_UPDATED',
        actorId: access.userId,
        fields: { labelIds },
      }, session);
      return { labelIds, version: taskVersion(updated) };
    });
  }

  private labelId(value: string): ObjectId {
    if (!ObjectId.isValid(value)) throw new NotFoundException('Label was not found in this project');
    return new ObjectId(value);
  }

  private normalizeName(value: string) {
    const name = value.trim().replace(/\s+/g, ' ').normalize('NFC');
    return { name, normalizedName: name.toLowerCase().normalize('NFC') };
  }

  private toResponse({ _id, normalizedName, ...label }: ProjectLabel) {
    return { id: _id.toHexString(), ...label };
  }

  private throwWriteError(error: unknown): never {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new ConflictException({
        code: 'LABEL_NAME_CONFLICT',
        message: 'A label with this name already exists in the project',
      });
    }
    throw error;
  }
}
