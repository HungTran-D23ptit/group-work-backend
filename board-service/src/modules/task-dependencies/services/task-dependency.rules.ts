import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { WorkTask } from '../../work-shared/work-task.repository';
import { canUpdateTasks, isManager } from '../../work-shared/work-policy';

export function assertCanEditDependencies(task: WorkTask, access: ProjectAccessContext): void {
  if (!canUpdateTasks(access)) {
    throw new ForbiddenException('Bạn không có quyền cập nhật công việc trong dự án này');
  }
  if (!isManager(access) && !task.assigneeIds.includes(access.userId)) {
    throw new ForbiddenException('Only the Owner or the task assignee can change its dependencies');
  }
}

export function validatePrerequisites(taskId: string, prerequisiteIds: string[], projectTasks: WorkTask[]): void {
  if (prerequisiteIds.includes(taskId)) {
    throw new BadRequestException('A task cannot depend on itself');
  }
  const byId = new Map(projectTasks.map((task) => [task.id, task]));
  const invalid = prerequisiteIds.filter((id) => {
    const task = byId.get(id);
    return !task || task.deleted;
  });
  if (invalid.length) {
    throw new BadRequestException(`Prerequisite tasks not found in this project: ${invalid.join(', ')}`);
  }
  const cycle = findCycleThrough(taskId, prerequisiteIds, byId);
  if (cycle) {
    throw new ConflictException(`Dependency cycle detected: ${cycle.join(' -> ')}`);
  }
}

export function findCycleThrough(
  taskId: string,
  prerequisiteIds: string[],
  byId: Map<string, Pick<WorkTask, 'id' | 'dependsOnTaskIds'>>,
): string[] | null {
  for (const start of prerequisiteIds) {
    const stack: { id: string; path: string[] }[] = [{ id: start, path: [taskId, start] }];
    const seen = new Set<string>();
    while (stack.length) {
      const { id, path } = stack.pop()!;
      if (id === taskId) return path;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const next of byId.get(id)?.dependsOnTaskIds ?? []) {
        stack.push({ id: next, path: [...path, next] });
      }
    }
  }
  return null;
}

export type DependencyIssueType =
  | 'MISSING_PREREQUISITE'
  | 'DELETED_PREREQUISITE'
  | 'CYCLE'
  | 'STARTED_WHILE_BLOCKED'
  | 'PREREQUISITE_REOPENED';

export interface DependencyIssue {
  type: DependencyIssueType;
  taskId: string;
  prerequisiteTaskId: string | null;
  message: string;
}

export function findDependencyIssues(projectTasks: WorkTask[]): DependencyIssue[] {
  const byId = new Map(projectTasks.map((task) => [task.id, task]));
  const issues: DependencyIssue[] = [];
  const reportedCycles = new Set<string>();

  for (const task of projectTasks) {
    if (task.deleted) continue;
    for (const prereqId of task.dependsOnTaskIds) {
      const prereq = byId.get(prereqId);
      if (!prereq) {
        issues.push({ type: 'MISSING_PREREQUISITE', taskId: task.id, prerequisiteTaskId: prereqId, message: 'Prerequisite task no longer exists' });
        continue;
      }
      if (prereq.deleted) {
        issues.push({ type: 'DELETED_PREREQUISITE', taskId: task.id, prerequisiteTaskId: prereqId, message: 'Prerequisite task was deleted' });
        continue;
      }
      if (prereq.status !== 'DONE') {
        if (task.status === 'IN_PROGRESS') {
          issues.push({ type: 'STARTED_WHILE_BLOCKED', taskId: task.id, prerequisiteTaskId: prereqId, message: 'Task is in progress but its prerequisite is not done' });
        } else if (task.status === 'REVIEW' || task.status === 'DONE') {
          issues.push({ type: 'PREREQUISITE_REOPENED', taskId: task.id, prerequisiteTaskId: prereqId, message: 'Prerequisite is not done anymore while this task was already submitted or done' });
        }
      }
    }
    const others = task.dependsOnTaskIds.filter((id) => id !== task.id);
    const cycle = findCycleThrough(task.id, others, byId);
    if (cycle) {
      const key = [...new Set(cycle)].sort().join('|');
      if (!reportedCycles.has(key)) {
        reportedCycles.add(key);
        issues.push({ type: 'CYCLE', taskId: task.id, prerequisiteTaskId: null, message: `Dependency cycle: ${cycle.join(' -> ')}` });
      }
    }
  }
  return issues;
}
