import { BadRequestException } from '@nestjs/common';
import type { TaskTimelineDto } from './task.dto';

const DAY = 86_400_000;
const VIETNAM_OFFSET = 7 * 3_600_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
export const TASK_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export function taskDay(value: string, field: string, end = false): Date {
  const utc = new Date(`${value}T00:00:00.000Z`);
  if (
    !DATE_ONLY.test(value) ||
    !Number.isFinite(utc.getTime()) ||
    utc.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
  }
  return new Date(utc.getTime() - VIETNAM_OFFSET + (end ? DAY - 1 : 0));
}

export function calendarDay(value: Date): string;
export function calendarDay(value?: Date | null): string | null;
export function calendarDay(value?: Date | null): string | null {
  return value
    ? new Date(value.getTime() + VIETNAM_OFFSET).toISOString().slice(0, 10)
    : null;
}

export function storedTaskDate(value: unknown): Date | null {
  return value instanceof Date && Number.isFinite(value.getTime()) ? value : null;
}

export function taskTimelineRange(query: Pick<TaskTimelineDto, 'view' | 'anchor' | 'from' | 'to'>) {
  const { view, anchor, from, to } = query;
  let start: Date;
  let endExclusive: Date;
  if (view !== undefined && anchor !== undefined && from === undefined && to === undefined) {
    const anchorDay = taskDay(anchor, 'anchor');
    const local = new Date(anchorDay.getTime() + VIETNAM_OFFSET);
    if (view === 'week') {
      const sinceMonday = (local.getUTCDay() + 6) % 7;
      start = new Date(anchorDay.getTime() - sinceMonday * DAY);
      endExclusive = new Date(start.getTime() + 7 * DAY);
    } else {
      local.setUTCDate(1);
      start = new Date(local.getTime() - VIETNAM_OFFSET);
      local.setUTCMonth(local.getUTCMonth() + 1);
      endExclusive = new Date(local.getTime() - VIETNAM_OFFSET);
    }
  } else if (from !== undefined && to !== undefined && view === undefined && anchor === undefined) {
    start = taskDay(from, 'from');
    const end = taskDay(to, 'to', true);
    if (start > end) throw new BadRequestException('to must be on or after from');
    endExclusive = new Date(end.getTime() + 1);
  } else {
    throw new BadRequestException('Supply view and anchor or both from and to');
  }

  const firstDay = calendarDay(start);
  const lastDay = calendarDay(new Date(endExclusive.getTime() - 1));
  if (!DATE_ONLY.test(firstDay) || !DATE_ONLY.test(lastDay)) {
    throw new BadRequestException('Timeline boundaries must be YYYY-MM-DD dates');
  }
  return { start, endExclusive, range: { from: firstDay, to: lastDay, timeZone: TASK_TIME_ZONE } };
}

export function assertDateOrder(
  start: Date,
  due: Date | null | undefined,
): void {
  if (!due || calendarDay(start) > calendarDay(due)) {
    throw new BadRequestException(
      'The due date must be on or after the start date',
    );
  }
}
