import { Injectable } from '@nestjs/common';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { WorkTask, WorkTaskRepository, WorkTaskStatus } from '../../work-shared/work-task.repository';
import {
  assertCanEditDependencies,
  DependencyIssue,
  findDependencyIssues,
  validatePrerequisites,
} from './task-dependency.rules';

export interface PrerequisiteView {
  taskId: string;
  title: string | null;
  status: WorkTaskStatus | null;
  state: 'DONE' | 'PENDING' | 'DELETED' | 'MISSING';
}

export interface TaskDependencyView {
  taskId: string;
  blocked: boolean;
  blockingTaskIds: string[];
  prerequisites: PrerequisiteView[];
  dependents: { taskId: string; title: string | null; status: WorkTaskStatus }[];
}

export function buildDependencyView(task: WorkTask, projectTasks: WorkTask[]): TaskDependencyView {
  const byId = new Map(projectTasks.map((t) => [t.id, t]));
  const prerequisites: PrerequisiteView[] = task.dependsOnTaskIds.map((id) => {
    const prereq = byId.get(id);
    if (!prereq) return { taskId: id, title: null, status: null, state: 'MISSING' };
    if (prereq.deleted) return { taskId: id, title: prereq.title, status: prereq.status, state: 'DELETED' };
    return { taskId: id, title: prereq.title, status: prereq.status, state: prereq.status === 'DONE' ? 'DONE' : 'PENDING' };
  });
  const blockingTaskIds = prerequisites.filter((p) => p.state === 'PENDING').map((p) => p.taskId);
  const dependents = projectTasks
    .filter((t) => !t.deleted && t.dependsOnTaskIds.includes(task.id))
    .map((t) => ({ taskId: t.id, title: t.title, status: t.status }));
  return { taskId: task.id, blocked: blockingTaskIds.length > 0, blockingTaskIds, prerequisites, dependents };
}

@Injectable()
export class TaskDependencyService {
  constructor(private readonly tasks: WorkTaskRepository) {}

  async get(projectId: string, taskId: string): Promise<TaskDependencyView> {
    const task = await this.tasks.requireActive(projectId, taskId);
    return buildDependencyView(task, await this.tasks.listProject(projectId));
  }

  async set(projectId: string, taskId: string, prerequisiteIds: string[], access: ProjectAccessContext): Promise<TaskDependencyView> {
    const task = await this.tasks.requireActive(projectId, taskId);
    assertCanEditDependencies(task, access);
    const ids = [...new Set(prerequisiteIds.map((id) => id.trim()))];
    const projectTasks = await this.tasks.listProject(projectId);
    validatePrerequisites(task.id, ids, projectTasks);
    await this.tasks.setDependencies(projectId, task.id, ids, access.userId);
    const updated = { ...task, dependsOnTaskIds: ids };
    return buildDependencyView(updated, projectTasks.map((t) => (t.id === task.id ? updated : t)));
  }

  async remove(projectId: string, taskId: string, prerequisiteId: string, access: ProjectAccessContext): Promise<TaskDependencyView> {
    const task = await this.tasks.requireActive(projectId, taskId);
    assertCanEditDependencies(task, access);
    const ids = task.dependsOnTaskIds.filter((id) => id !== prerequisiteId);
    await this.tasks.setDependencies(projectId, task.id, ids, access.userId);
    const updated = { ...task, dependsOnTaskIds: ids };
    const projectTasks = await this.tasks.listProject(projectId);
    return buildDependencyView(updated, projectTasks.map((t) => (t.id === task.id ? updated : t)));
  }

  async blocked(projectId: string): Promise<TaskDependencyView[]> {
    const projectTasks = await this.tasks.listProject(projectId);
    return projectTasks
      .filter((t) => !t.deleted && t.status !== 'DONE' && t.dependsOnTaskIds.length)
      .map((t) => buildDependencyView(t, projectTasks))
      .filter((view) => view.blocked);
  }

  async issues(projectId: string): Promise<{ items: DependencyIssue[]; total: number }> {
    const items = findDependencyIssues(await this.tasks.listProject(projectId));
    return { items, total: items.length };
  }
}
