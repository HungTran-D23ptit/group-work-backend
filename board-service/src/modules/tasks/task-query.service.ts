import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ClientSession, Document, Filter } from 'mongodb';
import { WorkspaceClient } from '../../common/clients/workspace.client';
import { canonicalId, idFilter, idToString, projectIdFilter } from '../../common/utils/id-filter';
import { escapeRegex, resolvePage, toPage } from '../../common/utils/pagination';
import { KanbanStore } from '../kanban/kanban.store';
import { calendarDay, storedTaskDate, taskDay, taskTimelineRange, TASK_TIME_ZONE } from './task-dates';
import { assigneeScope, HAS_DUE_DATE, NORMALIZED_STATUS, personalTaskStages, STATUS_BUCKETS } from './task-aggregation';
import {
  MyTasksDto,
  ProjectMyTasksDto,
  TaskCalendarDto,
  TaskFilterDto,
  TaskListField,
  TaskSearchDto,
  TaskTimelineDto,
} from './task.dto';
import {
  TASK_STATUS_GROUPS,
  taskAssignees,
  taskDependencies,
  TaskPriority,
  TaskRecord,
  TaskStatusGroup,
  taskStatus,
  taskStatusFilter,
  taskVersion,
} from './task.model';
import { TASK_ROW_FIELDS, toTaskRow } from './task-row';
import { TaskStore } from './task-store.service';
import type {
  MyTasksResponseDto,
  PersonalTaskStatsDto,
  TaskTimelineResponseDto,
  TimelineScheduleIssue,
} from './task-view.dto';

type ListRow = TaskRecord & { groupKey?: string | null; noDue?: number };
type PersonalTaskRow = TaskRecord & { status: TaskStatusGroup; isOverdue: boolean };
type TaskPage<T> = { items: T[]; count: { total: number }[] };
type PersonalStatusCount = { _id: TaskStatusGroup; count: number; overdue: number };

const TASK_CODE_ORDER = { code: 1, _id: 1 } as const;
const HAS_START_DATE = { $eq: [{ $type: '$startDate' }, 'date'] };
const NO_DUE_DATE = { $cond: [HAS_DUE_DATE, 0, 1] };
const HAS_SCHEDULE = {
  $cond: [
    { $and: [HAS_START_DATE, HAS_DUE_DATE] },
    { $lte: [
      { $dateTrunc: { date: '$startDate', unit: 'day', timezone: '+07:00' } },
      { $dateTrunc: { date: '$dueDate', unit: 'day', timezone: '+07:00' } },
    ] },
    false,
  ],
};
const PRIORITY_ORDER = ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const SORT_KEY: Record<TaskListField, string> = {
  dueDate: 'dueDate',
  priority: 'priorityRank',
  status: 'statusRank',
  assignee: 'primaryAssignee',
};
const GROUP_KEY: Record<TaskListField, string> = {
  dueDate: 'dueDay',
  priority: 'effectivePriority',
  status: 'effectiveStatus',
  assignee: 'primaryAssignee',
};

function searchFilter(query: TaskSearchDto): Filter<TaskRecord> {
  const filter: Filter<TaskRecord> = {};
  if (query.q) {
    const term = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ code: term }, { title: term }];
  }
  if (query.labelId?.length) filter.labelIds = { $in: query.labelId.map(canonicalId) };
  if (query.dueFrom !== undefined || query.dueTo !== undefined) {
    const from = query.dueFrom === undefined ? null : taskDay(query.dueFrom, 'dueFrom');
    const to = query.dueTo === undefined ? null : taskDay(query.dueTo, 'dueTo', true);
    if (from && to && from > to) throw new BadRequestException('dueTo must be on or after dueFrom');
    filter.dueDate = { $type: 'date', ...(from && { $gte: from }), ...(to && { $lte: to }) };
  }
  return filter;
}

function listFilter(projectId: string, query: TaskFilterDto): Filter<TaskRecord> {
  const filter: Filter<TaskRecord> = {
    projectId: projectIdFilter(projectId),
    deletedAt: null,
    ...searchFilter(query),
  };
  if (query.assigneeId?.length) filter.$and = [assigneeScope(query.assigneeId)];
  if (query.status?.length) {
    filter.status = { $in: query.status.flatMap((status) => taskStatusFilter(status, query.view === 'list')) };
  }
  return filter;
}

function listOrdering(query: TaskFilterDto, groupBy: TaskListField | undefined): Document[] {
  const sortBy = query.sortBy ?? 'dueDate';
  const fields = new Set([sortBy, groupBy]);
  const keys: Document = { noDue: NO_DUE_DATE };
  if (fields.has('priority')) keys.effectivePriority = { $ifNull: ['$priority', TaskPriority.MEDIUM] };
  if (fields.has('status')) keys.effectiveStatus = NORMALIZED_STATUS;
  if (groupBy === 'dueDate') {
    keys.dueDay = {
      $cond: [
        HAS_DUE_DATE,
        { $dateToString: { format: '%Y-%m-%d', date: '$dueDate', timezone: TASK_TIME_ZONE } },
        null,
      ],
    };
  }
  if (fields.has('assignee')) {
    keys.primaryAssignee = {
      $ifNull: [
        { $toString: { $ifNull: ['$assigneeId', null] } },
        {
          $reduce: {
            input: { $ifNull: ['$assigneeIds', []] },
            initialValue: null,
            in: {
              $let: {
                vars: { id: { $toString: '$$this' } },
                in: { $cond: [
                  { $or: [{ $eq: ['$$value', null] }, { $lt: ['$$id', '$$value'] }] },
                  '$$id',
                  '$$value',
                ] },
              },
            },
          },
        },
      ],
    };
  }
  const ranks: Document = {};
  if (fields.has('priority')) ranks.priorityRank = { $indexOfArray: [PRIORITY_ORDER, '$effectivePriority'] };
  if (fields.has('status')) ranks.statusRank = { $indexOfArray: [TASK_STATUS_GROUPS, '$effectiveStatus'] };
  if (groupBy) ranks.groupKey = `$${GROUP_KEY[groupBy]}`;
  const sort: Record<string, 1 | -1> = { noDue: 1 };
  if (groupBy) {
    if (groupBy !== 'dueDate') sort[SORT_KEY[groupBy]] = 1;
    sort.groupKey = 1;
  }
  sort[SORT_KEY[sortBy]] ??= query.sortDir === 'desc' ? -1 : 1;
  return [
    { $set: keys },
    ...(Object.keys(ranks).length ? [{ $set: ranks }] : []),
    { $sort: { ...sort, ...TASK_CODE_ORDER } },
  ];
}

function pageGroups(items: ListRow[]) {
  const groups: { key: string | null; hasDueDate: boolean; offset: number; count: number }[] = [];
  for (const [offset, item] of items.entries()) {
    const key = item.groupKey ?? null;
    const hasDueDate = item.noDue === 0;
    const last = groups.at(-1);
    if (last?.key === key && last.hasDueDate === hasDueDate) {
      last.count++;
    } else {
      groups.push({ key, hasDueDate, offset, count: 1 });
    }
  }
  return groups;
}

function personalStats(now: Date, counts: PersonalStatusCount[]): PersonalTaskStatsDto {
  const tasksByStatus = { todo: 0, inProgress: 0, review: 0, done: 0 };
  let totalTasks = 0;
  let overdueTasks = 0;
  for (const { _id, count, overdue } of counts) {
    tasksByStatus[STATUS_BUCKETS[_id]] = count;
    totalTasks += count;
    overdueTasks += overdue;
  }
  return {
    generatedAt: now.toISOString(),
    totalTasks,
    tasksByStatus,
    overdueTasks,
    completionRate: totalTasks === 0 ? 0 : (tasksByStatus.done / totalTasks) * 100,
  };
}

@Injectable()
export class TaskQueryService {
  constructor(
    private readonly store: TaskStore,
    private readonly kanban: KanbanStore,
    private readonly workspace: WorkspaceClient,
  ) {}

  async list(projectId: string, query: TaskFilterDto) {
    const filter = listFilter(projectId, query);
    const page = resolvePage(query);
    if (query.view !== 'list') {
      const result = await this.readPage([{ $match: filter }], page, [{ $sort: TASK_CODE_ORDER }]);
      return toPage(result.items, result.count[0]?.total ?? 0, page, (task) => ({
        id: idToString(task._id),
        code: task.code ?? null,
        title: task.title ?? null,
        status: taskStatus(task.status),
        assigneeId: task.assigneeId ? idToString(task.assigneeId) : null,
        assigneeIds: taskAssignees(task),
        labelIds: task.labelIds ?? [],
        dueDate: task.dueDate ?? null,
        version: taskVersion(task),
      }));
    }

    const groupBy = query.groupBy === 'none' ? undefined : query.groupBy;
    return this.store.snapshot(async (session) => {
      const result = await this.readPage([{ $match: filter }], page, listOrdering(query, groupBy), session);
      const board = await this.kanban.getBoard(projectId, session);
      return {
        ...toPage(result.items, result.count[0]?.total ?? 0, page, (task) => toTaskRow(task, board)),
        ...(groupBy ? { groups: pageGroups(result.items) } : {}),
      };
    });
  }

  async calendar(projectId: string, query: TaskCalendarDto) {
    const from = taskDay(query.from, 'from');
    const to = taskDay(query.to, 'to', true);
    if (from > to) throw new BadRequestException('to must be on or after from');
    const page = resolvePage(query);
    return this.store.snapshot(async (session) => {
      const result = await this.readPage([
        { $match: { projectId: projectIdFilter(projectId), deletedAt: null, dueDate: { $gte: from, $type: 'date' } } },
        { $set: { calendarStart: { $ifNull: ['$startDate', '$dueDate'] } } },
        { $match: { calendarStart: { $lte: to } } },
      ], page, [{ $sort: { calendarStart: 1, _id: 1 } }], session);
      const board = await this.kanban.getBoard(projectId, session);
      return toPage(result.items, result.count[0]?.total ?? 0, page, (task) => ({
        ...toTaskRow(task, board),
        startDate: calendarDay(task.startDate ?? task.dueDate),
        dueDate: calendarDay(task.dueDate),
      }));
    });
  }

  async myTasks(query: MyTasksDto, authorization?: string) {
    if (!authorization) throw new UnauthorizedException('A bearer access token is required');
    const { userId, projectIds } = await this.workspace.getMyProjects(authorization, query.workspaceId);
    return this.readMyTasks(projectIds, userId, query);
  }

  projectMyTasks(projectId: string, userId: string, query: ProjectMyTasksDto) {
    return this.readMyTasks([projectId], userId, query);
  }

  async timeline(projectId: string, query: TaskTimelineDto): Promise<TaskTimelineResponseDto> {
    const { start, endExclusive, range } = taskTimelineRange(query);
    const page = resolvePage(query);
    const unscheduledPage = resolvePage({ page: query.unscheduledPage, limit: query.unscheduledLimit });
    const scope = { projectId: projectIdFilter(projectId), deletedAt: null };
    const fields = { ...TASK_ROW_FIELDS, dependsOnTaskIds: 1 };
    const overlaps = {
      ...scope,
      startDate: { $lt: endExclusive, $type: 'date' },
      dueDate: { $gte: start, $type: 'date' },
      $expr: HAS_SCHEDULE,
    };

    return this.store.snapshot(async (session) => {
      const scheduled = await this.readPage(
        [{ $match: overlaps }],
        page, [{ $sort: { startDate: 1, dueDate: 1, ...TASK_CODE_ORDER } }], session, fields,
      );
      const unscheduled = await this.readPage(
        [{ $match: { ...scope, $expr: { $not: [HAS_SCHEDULE] } } }],
        unscheduledPage, [{ $sort: TASK_CODE_ORDER }], session, fields,
      );

      const referencedIds = new Set([...scheduled.items, ...unscheduled.items].flatMap(taskDependencies));
      const prerequisites = referencedIds.size ? await this.store.tasks.find({
        ...scope,
        _id: { $in: [...referencedIds].flatMap((id) => idFilter(id).$in) },
      }, { projection: { _id: 1 }, session }).toArray() : [];
      const validIds = new Map(prerequisites.map(({ _id }) => [canonicalId(idToString(_id)), idToString(_id)]));
      const board = await this.kanban.getBoard(projectId, session);

      const toTimelineRow = (task: TaskRecord) => {
        const startDate = calendarDay(storedTaskDate(task.startDate));
        const dueDate = calendarDay(storedTaskDate(task.dueDate));
        const scheduleIssues: TimelineScheduleIssue[] = [];
        if (startDate === null) scheduleIssues.push('MISSING_START_DATE');
        if (dueDate === null) scheduleIssues.push('MISSING_DUE_DATE');
        if (startDate && dueDate && startDate > dueDate) scheduleIssues.push('INVALID_DATE_ORDER');
        const dependsOnTaskIds = taskDependencies(task).flatMap((id) => {
          const validId = validIds.get(canonicalId(id));
          return validId === undefined ? [] : [validId];
        });
        return {
          ...toTaskRow(task, board),
          startDate,
          dueDate,
          scheduleIssues,
          dependsOnTaskIds: [...new Set(dependsOnTaskIds)],
        };
      };

      return {
        projectId: canonicalId(projectId),
        range,
        scheduled: toPage(scheduled.items, scheduled.count[0]?.total ?? 0, page, toTimelineRow),
        unscheduled: toPage(unscheduled.items, unscheduled.count[0]?.total ?? 0, unscheduledPage, toTimelineRow),
      };
    });
  }

  private async readMyTasks(
    projectIds: string[], userId: string, query: ProjectMyTasksDto,
  ): Promise<MyTasksResponseDto> {
    const now = new Date();
    const page = resolvePage(query);
    const filter = searchFilter(query);
    if (query.status?.length) filter.status = { $in: query.status };
    if (query.priority?.length) filter.priority = { $in: query.priority };
    if (query.overdue !== undefined) filter.isOverdue = query.overdue === 'true';
    if (!projectIds.length) {
      return { ...toPage([], 0, page, (task) => task), stats: personalStats(now, []) };
    }

    const scope = {
      projectId: { $in: [...new Set(projectIds)].flatMap((id) => projectIdFilter(id).$in) },
      deletedAt: null,
      ...assigneeScope([userId]),
    };
    const stages = personalTaskStages(scope, now);
    return this.store.snapshot(async (session) => {
      const result = await this.readPage<PersonalTaskRow>(
        [...stages, { $match: filter }],
        page,
        [
          { $set: { noDue: NO_DUE_DATE } },
          { $sort: { noDue: 1, dueDate: query.sortDir === 'desc' ? -1 : 1, ...TASK_CODE_ORDER } },
        ],
        session,
        { ...TASK_ROW_FIELDS, isOverdue: 1 },
      );
      const counts = await this.store.tasks.aggregate<PersonalStatusCount>([
        ...stages,
        { $group: { _id: '$status', count: { $sum: 1 }, overdue: { $sum: { $cond: ['$isOverdue', 1, 0] } } } },
      ], { session }).toArray();
      const boards = await this.kanban.boardsFor(result.items.map((item) => idToString(item.projectId)), session);
      return {
        ...toPage(result.items, result.count[0]?.total ?? 0, page, (task) => ({
          ...toTaskRow(task, boards.get(canonicalId(idToString(task.projectId)))),
          status: task.status,
          startDate: storedTaskDate(task.startDate),
          dueDate: storedTaskDate(task.dueDate),
          isOverdue: task.isOverdue,
        })),
        stats: personalStats(now, counts),
      };
    });
  }

  private async readPage<T extends TaskRecord = ListRow>(
    match: Document[],
    page: ReturnType<typeof resolvePage>,
    ordering: Document[],
    session?: ClientSession,
    fields: Document = TASK_ROW_FIELDS,
  ): Promise<TaskPage<T>> {
    const [result] = await this.store.tasks.aggregate<TaskPage<T>>([
      ...match,
      { $project: { ...fields, calendarStart: 1 } },
      ...ordering,
      { $facet: {
        items: [{ $skip: page.skip }, { $limit: page.limit },
          { $project: { ...fields, groupKey: 1, noDue: 1 } }],
        count: [{ $count: 'total' }],
      } },
    ], { session, allowDiskUse: true }).toArray();
    return result ?? { items: [], count: [] };
  }
}
