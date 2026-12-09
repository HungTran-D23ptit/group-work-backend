import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ProjectAccessContext } from '../../common/access/project-access.types';
import { ActivityEventPayload } from '../../common/interfaces/activity-event.interface';
import { ActivityPublisherService } from '../../common/services/activity-publisher.service';
import { WorkTask, WorkTaskRepository } from './work-task.repository';

export function findUnblockedDependents(completedTaskId: string, projectTasks: WorkTask[]): WorkTask[] {
  const byId = new Map(projectTasks.map((task) => [task.id, task]));
  return projectTasks.filter((task) => {
    if (task.deleted || task.status === 'DONE' || !task.dependsOnTaskIds.includes(completedTaskId)) return false;
    return task.dependsOnTaskIds.every((id) => {
      if (id === completedTaskId) return true;
      const prereq = byId.get(id);
      return !prereq || prereq.deleted || prereq.status === 'DONE';
    });
  });
}

@Injectable()
export class TaskUnblockNotifier {
  private readonly logger = new Logger(TaskUnblockNotifier.name);

  constructor(
    private readonly tasks: WorkTaskRepository,
    private readonly publisher: ActivityPublisherService,
  ) {}

  async notifyUnblocked(projectId: string, completedTaskId: string, access: ProjectAccessContext): Promise<number> {
    try {
      const projectTasks = await this.tasks.listProject(projectId);
      const completed = projectTasks.find((task) => task.id === completedTaskId);
      const unblocked = findUnblockedDependents(completedTaskId, projectTasks);
      let sent = 0;
      for (const task of unblocked) {
        const recipientIds = task.assigneeIds.filter((id) => id !== access.userId);
        const event: ActivityEventPayload = {
          eventId: randomUUID(),
          source: 'WORK',
          projectId,
          actorId: access.userId,
          actorName: access.userName,
          action: 'TASK_UNBLOCKED',
          entityType: 'TASK',
          entityId: task.id,
          summary: `Task is unblocked: all prerequisites are done${completed?.title ? ` (last: ${completed.title})` : ''}`,
          metadata: { completedTaskId },
          occurredAt: new Date().toISOString(),
          ...(recipientIds.length
            ? {
                notification: {
                  recipientIds,
                  type: 'TASK_UNBLOCKED',
                  title: task.title ? `"${task.title}" can be started now` : 'Your task can be started now',
                  target: { type: 'TASK', id: task.id, taskId: task.id },
                },
              }
            : {}),
        };
        await this.publisher.publish(event);
        sent += 1;
      }
      return sent;
    } catch (error) {
      this.logger.warn(`Could not send unblock notifications for task ${completedTaskId}: ${String(error)}`);
      return 0;
    }
  }
}
