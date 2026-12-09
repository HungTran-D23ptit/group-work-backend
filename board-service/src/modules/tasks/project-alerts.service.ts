import { ForbiddenException, Injectable } from '@nestjs/common';
import { ClientSession, ObjectId } from 'mongodb';
import { ProjectRole } from '../../common/access/project-access.types';
import { canonicalId, idToString, projectIdFilter } from '../../common/utils/id-filter';
import { resolvePage, toPage } from '../../common/utils/pagination';
import {
  PROJECT_ALERT_TYPES, ProjectAlertDto, ProjectAlertType, ProjectAlertsDto,
  ProjectAlertsQueryDto, TASK_ALERT_TYPES,
} from './project-insights.dto';
import { calendarDay, storedTaskDate, taskDay } from './task-dates';
import { isDoneStatus, TaskRecord, taskAssignees, taskDependencies, taskViewStatus } from './task.model';
import { TaskStore } from './task-store.service';

const REQUIREMENT_ALERT = 'REQUIREMENT_WITHOUT_TASK';
const DAY_MS = 86_400_000;
const MAX_QUERY_MS = 2000;

interface RequirementRecord {
  _id: ObjectId | string;
  title?: string;
  taskId?: unknown;
  taskIds?: unknown[];
}

function referenceIds(single?: unknown, multiple?: unknown[]): string[] {
  return [single, ...(Array.isArray(multiple) ? multiple : [])]
    .filter((value) => (typeof value === 'string' && value.length > 0) || value instanceof ObjectId)
    .map((value) => canonicalId(idToString(value)));
}

function byEntityId(a: ProjectAlertDto, b: ProjectAlertDto) {
  return (a.taskId ?? a.requirementId ?? '').localeCompare(b.taskId ?? b.requirementId ?? '');
}

@Injectable()
export class ProjectAlertsService {
  constructor(private readonly store: TaskStore) {}

  async list(projectId: string, role: ProjectRole, query: ProjectAlertsQueryDto): Promise<ProjectAlertsDto> {
    const includeRequirements = role === ProjectRole.OWNER;
    if (!includeRequirements && query.type === REQUIREMENT_ALERT) {
      throw new ForbiddenException('Only a project Owner can read requirement alerts');
    }

    const now = new Date();
    const today = taskDay(calendarDay(now), 'today');
    const endExclusive = new Date(today.getTime() + (query.dueSoonDays ?? 3) * DAY_MS);
    const page = resolvePage(query);
    const scope = { projectId: projectIdFilter(projectId), deletedAt: null };
    return this.store.snapshot(async (session) => {
      const tasks = await this.store.tasks.find(scope, {
        projection: {
          _id: 1, code: 1, title: 1, status: 1, dueDate: 1, completedAt: 1,
          assigneeId: 1, assigneeIds: 1, dependsOnTaskIds: 1,
          ...(includeRequirements && { requirementId: 1, requirementIds: 1 }),
        },
        maxTimeMS: MAX_QUERY_MS,
        session,
      }).toArray();
      const taskById = new Map(tasks.map((task) => [canonicalId(idToString(task._id)), task]));
      const alerts = this.taskAlerts(tasks, taskById, now, endExclusive);
      if (includeRequirements) {
        alerts.set(REQUIREMENT_ALERT, await this.requirementAlerts(scope, taskById, session));
      }
      const types = includeRequirements ? PROJECT_ALERT_TYPES : TASK_ALERT_TYPES;
      const counts = Object.fromEntries(types.map((type) => [type, alerts.get(type)?.length ?? 0]));
      const matchingTypes = query.type ? [query.type] : types;
      const matches = matchingTypes.flatMap((type) => alerts.get(type) ?? []);
      return {
        projectId: canonicalId(projectId),
        generatedAt: now.toISOString(),
        dueSoonThrough: calendarDay(new Date(endExclusive.getTime() - 1)),
        counts,
        ...toPage(matches.slice(page.skip, page.skip + page.limit), matches.length, page, (alert) => alert),
      };
    });
  }

  private taskAlerts(
    tasks: TaskRecord[], taskById: ReadonlyMap<string, TaskRecord>, now: Date, endExclusive: Date,
  ): Map<ProjectAlertType, ProjectAlertDto[]> {
    const overdue: ProjectAlertDto[] = [];
    const dueSoon: ProjectAlertDto[] = [];
    const completedLate: ProjectAlertDto[] = [];
    const blocked: ProjectAlertDto[] = [];
    for (const task of tasks) {
      const dueDate = storedTaskDate(task.dueDate);
      const row = {
        taskId: idToString(task._id),
        code: task.code ?? null,
        title: task.title ?? null,
        status: taskViewStatus(typeof task.status === 'string' ? task.status : null),
        assigneeIds: taskAssignees(task),
        dueDate: dueDate?.toISOString() ?? null,
      };
      if (isDoneStatus(typeof task.status === 'string' ? task.status : null)) {
        const completedAt = storedTaskDate(task.completedAt);
        if (dueDate && completedAt && completedAt > dueDate) {
          completedLate.push({ type: 'COMPLETED_LATE', ...row, completedAt: completedAt.toISOString() });
        }
        continue;
      }
      if (dueDate && dueDate < now) {
        overdue.push({ type: 'OVERDUE', ...row });
      } else if (dueDate && dueDate < endExclusive) {
        dueSoon.push({ type: 'DUE_SOON', ...row });
      }
      const blockedByTaskIds: string[] = [];
      let unresolvedDependencyCount = 0;
      for (const dependencyId of new Set(taskDependencies(task).map(canonicalId))) {
        const prerequisite = taskById.get(dependencyId);
        if (!prerequisite) {
          unresolvedDependencyCount++;
        } else if (!isDoneStatus(typeof prerequisite.status === 'string' ? prerequisite.status : null)) {
          blockedByTaskIds.push(idToString(prerequisite._id));
        }
      }
      if (blockedByTaskIds.length || unresolvedDependencyCount) {
        blocked.push({ type: 'BLOCKED', ...row, blockedByTaskIds, unresolvedDependencyCount });
      }
    }

    const byDueDate = (a: ProjectAlertDto, b: ProjectAlertDto) =>
      (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || byEntityId(a, b);
    return new Map([
      ['OVERDUE', overdue.sort(byDueDate)],
      ['DUE_SOON', dueSoon.sort(byDueDate)],
      ['COMPLETED_LATE', completedLate.sort((a, b) =>
        (b.completedAt ?? '').localeCompare(a.completedAt ?? '') || byEntityId(a, b))],
      ['BLOCKED', blocked.sort(byEntityId)],
    ]);
  }

  private async requirementAlerts(
    scope: { projectId: ReturnType<typeof projectIdFilter>; deletedAt: null },
    tasks: ReadonlyMap<string, TaskRecord>,
    session: ClientSession,
  ): Promise<ProjectAlertDto[]> {
    const requirements = await this.store.database.collection<RequirementRecord>('requirements')
      .find(scope, { projection: { _id: 1, title: 1, taskId: 1, taskIds: 1 }, maxTimeMS: MAX_QUERY_MS, session })
      .toArray();
    if (!requirements.length) return [];

    const linked = new Set<string>();
    for (const task of tasks.values()) {
      for (const id of referenceIds(task.requirementId, task.requirementIds)) linked.add(id);
    }
    const links = this.store.database.collection('requirement_evidence_links').find(scope, {
      projection: { taskId: 1, requirementId: 1 },
      maxTimeMS: MAX_QUERY_MS,
      session,
    });
    for await (const link of links) {
      const [taskId] = referenceIds(link.taskId);
      const [requirementId] = referenceIds(link.requirementId);
      if (requirementId && tasks.has(taskId)) linked.add(requirementId);
    }

    return requirements
      .filter(({ _id, taskId, taskIds }) => !linked.has(canonicalId(idToString(_id))) &&
        !referenceIds(taskId, taskIds).some((id) => tasks.has(id)))
      .map<ProjectAlertDto>(({ _id, title }) => ({
        type: REQUIREMENT_ALERT, requirementId: idToString(_id), title: typeof title === 'string' ? title : null,
      }))
      .sort(byEntityId);
  }
}
