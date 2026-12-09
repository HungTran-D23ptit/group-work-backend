import { Injectable } from '@nestjs/common';
import { idToString } from '../../../common/utils/id-filter';
import {
  TaskRecord,
  taskAssignees,
  taskDependencies,
  taskStatus,
} from '../../tasks/task.model';
import { TaskStore } from '../../tasks/task-store.service';

export interface TaskSnapshot {
  id: string;
  projectId: string;
  title: string | null;
  status: string;
  assigneeIds: string[];
  dependsOnTaskIds: string[];
}

export function toTaskSnapshot(task: TaskRecord): TaskSnapshot {
  return {
    id: idToString(task._id),
    projectId: idToString(task.projectId),
    title: task.title ?? null,
    status: taskStatus(task.status),
    assigneeIds: taskAssignees(task),
    dependsOnTaskIds: taskDependencies(task),
  };
}

@Injectable()
export class TaskReferenceService {
  constructor(private readonly store: TaskStore) {}

  async getTask(projectId: string, taskId: string): Promise<TaskSnapshot> {
    return toTaskSnapshot(await this.store.get(projectId, taskId));
  }
}
