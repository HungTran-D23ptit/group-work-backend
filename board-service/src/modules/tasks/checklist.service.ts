import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { ProjectAccessContext } from '../../common/access/project-access.types';
import { CreateChecklistItemDto, UpdateChecklistItemDto } from './checklist.dto';
import { ChecklistItem, TaskAction, TaskRecord, taskVersion } from './task.model';
import { assertTaskEditor, assertTaskWriter } from './task-permissions';
import { TaskStore } from './task-store.service';

const MAX_ITEMS = 100;

@Injectable()
export class ChecklistService {
  constructor(private readonly store: TaskStore) {}

  async list(projectId: string, taskId: string) {
    return this.toResponse(await this.store.get(projectId, taskId));
  }

  create(projectId: string, taskId: string, dto: CreateChecklistItemDto, access: ProjectAccessContext) {
    return this.change(projectId, taskId, dto.version, access, (items, now) => {
      if (items.length >= MAX_ITEMS) {
        throw new ConflictException({
          code: 'CHECKLIST_LIMIT_REACHED',
          message: `A task can have at most ${MAX_ITEMS} checklist items`,
        });
      }
      const item: ChecklistItem = {
        id: new ObjectId().toHexString(),
        title: dto.title,
        completed: false,
        createdBy: access.userId,
        createdAt: now,
        updatedBy: access.userId,
        updatedAt: now,
      };
      return { items: [...items, item], action: 'CHECKLIST_ITEM_ADDED' };
    });
  }

  update(
    projectId: string,
    taskId: string,
    itemId: string,
    dto: UpdateChecklistItemDto,
    access: ProjectAccessContext,
  ) {
    if (dto.title === undefined && dto.completed === undefined) {
      throw new BadRequestException('Provide a title or completed value');
    }
    return this.change(projectId, taskId, dto.version, access, (items, now) => {
      const item = this.getItem(items, itemId);
      const title = dto.title ?? item.title;
      const completed = dto.completed ?? item.completed;
      if (title === item.title && completed === item.completed) return;
      const updated = { ...item, title, completed, updatedBy: access.userId, updatedAt: now };
      return {
        items: items.map((entry) => (entry.id === item.id ? updated : entry)),
        action: completed === item.completed ? 'CHECKLIST_ITEM_UPDATED' : 'CHECKLIST_ITEM_TOGGLED',
      };
    });
  }

  remove(
    projectId: string,
    taskId: string,
    itemId: string,
    version: number,
    access: ProjectAccessContext,
  ) {
    return this.change(projectId, taskId, version, access, (items) => {
      const item = this.getItem(items, itemId);
      return { items: items.filter((entry) => entry.id !== item.id), action: 'CHECKLIST_ITEM_DELETED' };
    });
  }

  private getItem(items: ChecklistItem[], itemId: string): ChecklistItem {
    const item = items.find((entry) => entry.id === itemId);
    if (!item) throw new NotFoundException('Checklist item was not found on this task');
    return item;
  }

  private change(
    projectId: string,
    taskId: string,
    version: number,
    access: ProjectAccessContext,
    update: (items: ChecklistItem[], now: Date) => { items: ChecklistItem[]; action: TaskAction } | void,
  ) {
    assertTaskWriter(access);
    return this.store.transaction(projectId, async (session) => {
      const task = await this.store.get(projectId, taskId, session);
      assertTaskEditor(task, access);
      this.store.assertVersion(task, version);
      const now = new Date();
      const change = update(task.checklistItems ?? [], now);
      if (!change) return this.toResponse(task);
      const updated = await this.store.change(projectId, task, {
        action: change.action,
        actorId: access.userId,
        occurredAt: now,
        fields: { checklistItems: change.items },
      }, session);
      return this.toResponse(updated);
    });
  }

  private toResponse(task: TaskRecord) {
    const items = task.checklistItems ?? [];
    const total = items.length;
    const completed = items.filter((item) => item.completed).length;
    return {
      items,
      progress: { completed, total, percent: total ? Math.floor((completed * 100) / total) : 0 },
      version: taskVersion(task),
    };
  }
}
