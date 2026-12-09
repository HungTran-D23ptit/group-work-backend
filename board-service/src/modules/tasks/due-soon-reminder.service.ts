import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ActivityClient } from '../../common/clients/activity.client';
import { idToString } from '../../common/utils/id-filter';
import { calendarDay, storedTaskDate } from './task-dates';
import { isDoneStatus, taskAssignees } from './task.model';
import { TaskStore } from './task-store.service';

const HOUR_MS = 3_600_000;
const DEFAULT_INTERVAL_MS = 15 * 60_000;
const DEFAULT_WINDOW_HOURS = 48;
const INITIAL_DELAY_MS = 15_000;
const SCAN_LIMIT = 200;

@Injectable()
export class DueSoonReminderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DueSoonReminderService.name);
  private initialTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly store: TaskStore,
    private readonly activityClient: ActivityClient,
  ) {}

  onModuleInit(): void {
    const intervalMs = this.resolveIntervalMs();
    if (intervalMs <= 0) {
      return;
    }
    this.initialTimer = setTimeout(() => {
      void this.runScheduledScan();
    }, INITIAL_DELAY_MS);
    this.initialTimer.unref();

    this.intervalTimer = setInterval(() => {
      void this.runScheduledScan();
    }, intervalMs);
    this.intervalTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  async scanAndNotify(now = new Date()): Promise<{ scanned: number; notified: number }> {
    const windowHours = this.resolveWindowHours();
    const cutoff = new Date(now.getTime() + windowHours * HOUR_MS);
    const tasks = await this.store.tasks
      .find(
        {
          deletedAt: null,
          dueDate: { $gte: now, $lte: cutoff },
        },
        {
          projection: {
            _id: 1,
            projectId: 1,
            code: 1,
            title: 1,
            status: 1,
            dueDate: 1,
            assigneeId: 1,
            assigneeIds: 1,
          },
          limit: SCAN_LIMIT,
        },
      )
      .toArray();

    let notified = 0;
    for (const task of tasks) {
      const status = typeof task.status === 'string' ? task.status : null;
      if (isDoneStatus(status)) {
        continue;
      }
      const dueDate = storedTaskDate(task.dueDate);
      if (!dueDate) {
        continue;
      }
      const recipients = Array.from(new Set(taskAssignees(task).filter(Boolean)));
      if (recipients.length === 0) {
        continue;
      }
      const taskId = idToString(task._id);
      const projectId = idToString(task.projectId);
      const dueDay = calendarDay(dueDate);
      if (!taskId || !projectId || !dueDay) {
        continue;
      }
      const formattedDay = dueDay.split('-').reverse().join('/');
      const taskLabel = task.code ? `${task.code} - ${task.title ?? 'Công việc'}` : (task.title ?? 'Công việc');
      try {
        await this.activityClient.sendNotification({
          sourceEventId: `due-soon:${taskId}:${dueDay}`,
          projectId,
          recipientIds: recipients,
          type: 'TASK_DUE_SOON',
          title: 'Công việc sắp đến hạn',
          body: `Công việc "${taskLabel}" sẽ đến hạn vào ngày ${formattedDay}.`,
          target: {
            type: 'TASK',
            id: taskId,
            taskId,
          },
        });
        notified++;
      } catch (error: unknown) {
        this.logger.warn(
          `Failed to send due-soon reminder for task ${taskId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    return { scanned: tasks.length, notified };
  }

  private async runScheduledScan(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      const result = await this.scanAndNotify();
      if (result.notified > 0) {
        this.logger.log(
          `Dispatched ${result.notified} due-soon task notification(s) out of ${result.scanned} scanned`,
        );
      }
    } catch (error: unknown) {
      this.logger.warn(
        `Due-soon reminder scan failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      this.running = false;
    }
  }

  private resolveIntervalMs(): number {
    const raw = process.env.DUE_SOON_CHECK_INTERVAL_MS;
    if (raw === undefined || raw === '') {
      return DEFAULT_INTERVAL_MS;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_INTERVAL_MS;
  }

  private resolveWindowHours(): number {
    const raw = process.env.DUE_SOON_WINDOW_HOURS;
    if (raw === undefined || raw === '') {
      return DEFAULT_WINDOW_HOURS;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_WINDOW_HOURS;
  }
}

