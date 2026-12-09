import { Injectable } from '@nestjs/common';
import {
  WorkClient,
  WorkProjectTask,
} from '../../../common/clients/work.client';
import {
  CompletedLateTaskSummary,
  DashboardStats,
  MemberTaskStats,
  OverdueTaskSummary,
  TaskStatusCounts,
} from '../dtos/dashboard-stats.dto';

const DAY_MS = 24 * 60 * 60 * 1000;
const STATUS_BUCKETS = {
  TODO: 'todo',
  IN_PROGRESS: 'inProgress',
  REVIEW: 'review',
  DONE: 'done',
} as const satisfies Record<string, keyof TaskStatusCounts>;

type TaskStatus = keyof typeof STATUS_BUCKETS;

@Injectable()
export class DashboardService {
  constructor(private readonly workClient: WorkClient) {}

  async getDashboard(
    projectId: string,
    includeMemberStats = true,
  ): Promise<DashboardStats> {
    const now = new Date();
    const tasksByStatus: TaskStatusCounts = {
      todo: 0,
      inProgress: 0,
      review: 0,
      done: 0,
    };
    const overdueTasks: OverdueTaskSummary[] = [];
    const completedLateTasks: CompletedLateTaskSummary[] = [];
    const members = new Map<string, MemberTaskStats>();
    let totalTasks = 0;

    const tasks = await this.workClient.getProjectTasks(projectId);

    for (const task of tasks) {
      const status = this.normalizeStatus(task.status);
      const done = status === 'DONE';
      totalTasks += 1;
      tasksByStatus[STATUS_BUCKETS[status]] += 1;

      const completedBy =
        done && typeof task.completedByUserId === 'string' && task.completedByUserId
          ? task.completedByUserId
          : null;
      const assigneeIds = done && completedBy ? [completedBy] : this.getAssigneeIds(task);
      const dueDate = this.parseDate(task.dueDate);
      const completedAt = this.parseDate(task.completedAt);
      const overdue = status !== 'DONE' && dueDate !== null && dueDate < now;
      const completedLate =
        done && dueDate !== null && completedAt !== null && completedAt > dueDate;

      if (dueDate !== null && (overdue || completedLate)) {
        const summary = {
          taskId: String(task._id),
          title: typeof task.title === 'string' ? task.title : '',
          dueDate: dueDate.toISOString(),
          assigneeIds,
        };
        if (status !== 'DONE' && overdue) {
          overdueTasks.push({
            ...summary,
            status,
            daysOverdue: Math.ceil((now.getTime() - dueDate.getTime()) / DAY_MS),
          });
        } else if (completedAt !== null) {
          completedLateTasks.push({
            ...summary,
            completedAt: completedAt.toISOString(),
            daysLate: Math.ceil(
              (completedAt.getTime() - dueDate.getTime()) / DAY_MS,
            ),
          });
        }
      }

      if (!includeMemberStats) {
        continue;
      }

      for (const userId of assigneeIds) {
        const member = members.get(userId) ?? {
          userId,
          total: 0,
          done: 0,
          overdue: 0,
          completedLate: 0,
        };
        member.total += 1;
        member.done += Number(done);
        member.overdue += Number(overdue);
        member.completedLate += Number(completedLate);
        members.set(userId, member);
      }
    }

    return {
      projectId,
      generatedAt: now.toISOString(),
      totalTasks,
      tasksByStatus,
      overdueTasks: { count: overdueTasks.length, tasks: overdueTasks },
      completedLateTasks: {
        count: completedLateTasks.length,
        tasks: completedLateTasks,
      },
      completionRate:
        totalTasks === 0 ? 0 : (tasksByStatus.done / totalTasks) * 100,
      tasksByMember: [...members.values()].sort((a, b) =>
        a.userId.localeCompare(b.userId),
      ),
    };
  }

  private parseDate(value: unknown): Date | null {
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value;
    }
    if (typeof value === 'string' && value.trim().length > 0) {
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    return null;
  }

  private normalizeStatus(status: unknown): TaskStatus {
    const normalized = typeof status === 'string' ? status.toUpperCase() : '';
    switch (normalized) {
      case 'DONE':
      case 'COMPLETED':
        return 'DONE';
      case 'IN_PROGRESS':
      case 'REVIEW':
        return normalized;
      default:
        return 'TODO';
    }
  }

  private getAssigneeIds(task: WorkProjectTask): string[] {
    const ids = Array.isArray(task.assigneeIds) ? task.assigneeIds : [];
    const assignees = [...ids, task.assigneeId].filter(
      (id): id is string => typeof id === 'string' && id.length > 0,
    );
    return [...new Set(assignees)];
  }
}
