import { Injectable } from '@nestjs/common';
import { ProjectRole } from '../../common/access/project-access.types';
import { WorkspaceClient } from '../../common/clients/workspace.client';
import { canonicalId, projectIdFilter } from '../../common/utils/id-filter';
import { assigneeScope, personalTaskStages, STATUS_BUCKETS } from './task-aggregation';
import { TaskRecord, TaskStatusGroup, taskAssignees } from './task.model';
import { TaskStore } from './task-store.service';

type ProgressTask = TaskRecord & { status: TaskStatusGroup; isOverdue: boolean };

function memberProgress(userId: string) {
  return {
    userId, totalTasks: 0, todo: 0, inProgress: 0, review: 0, done: 0,
    openTasks: 0, overdueTasks: 0, completionRate: 0,
  };
}

@Injectable()
export class ProjectProgressService {
  constructor(private readonly store: TaskStore, private readonly workspace: WorkspaceClient) {}

  async team(projectId: string, authorization: string) {
    const roster = await this.workspace.getProjectMembers(projectId, authorization);
    const members = new Map(roster.map(({ userId, role }) => [
      canonicalId(userId), { ...memberProgress(userId), role },
    ]));
    const now = new Date();
    const unassignedTaskCount = await this.count(projectId, now, members);
    return {
      projectId: canonicalId(projectId),
      generatedAt: now.toISOString(),
      members: [...members.values()].sort((a, b) => a.userId.localeCompare(b.userId)),
      unassignedTaskCount,
    };
  }

  async personal(projectId: string, userId: string) {
    const now = new Date();
    const member = memberProgress(userId);
    await this.count(projectId, now, new Map([[canonicalId(userId), member]]), userId);
    return { projectId: canonicalId(projectId), generatedAt: now.toISOString(), member };
  }

  private async count(
    projectId: string,
    now: Date,
    members: ReadonlyMap<string, ReturnType<typeof memberProgress> & { role?: ProjectRole }>,
    userId?: string,
  ) {
    let unassignedTaskCount = 0;
    const scope = {
      projectId: projectIdFilter(projectId),
      deletedAt: null,
      ...(userId !== undefined && assigneeScope([userId])),
    };
    const tasks = this.store.tasks.aggregate<ProgressTask>([
      ...personalTaskStages(scope, now),
      { $project: { assigneeId: 1, assigneeIds: 1, status: 1, isOverdue: 1 } },
    ], { maxTimeMS: 2000 });
    for await (const task of tasks) {
      const assignees = new Set(taskAssignees(task).map(canonicalId));
      if (assignees.size === 0) unassignedTaskCount++;
      for (const assignee of assignees) {
        const member = members.get(assignee);
        if (!member) continue;
        member.totalTasks++;
        member[STATUS_BUCKETS[task.status]]++;
        member.overdueTasks += Number(task.isOverdue);
      }
    }
    for (const member of members.values()) {
      member.openTasks = member.totalTasks - member.done;
      member.completionRate = member.totalTasks ? (member.done / member.totalTasks) * 100 : 0;
    }
    return unassignedTaskCount;
  }
}
