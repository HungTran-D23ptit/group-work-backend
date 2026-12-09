import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Document, Filter } from 'mongodb';
import { Connection } from 'mongoose';
import { idFilter, idToString, projectIdFilter } from '../../../common/utils/id-filter';

const QUERY_TIMEOUT_MS = 1500;
const INACTIVE_EVIDENCE_STATUSES = new Set(['WITHDRAWN', 'REPLACED']);

export interface ReportSourcePayload {
  tasks: Document[];
  results: Document[];
  evidences: Document[];
}

@Injectable()
export class ReportSourceService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async load(projectId: string): Promise<ReportSourcePayload> {
    const db = this.connection.db!;
    const project = projectIdFilter(projectId);
    const tasks = await db
      .collection('tasks')
      .find({ projectId: project, deletedAt: null } as Filter<Document>, {
        projection: {
          _id: 1,
          title: 1,
          status: 1,
          priority: 1,
          dueDate: 1,
          dueDateHistory: 1,
          createdAt: 1,
          assigneeId: 1,
          assigneeIds: 1,
          cancelled: 1,
          description: 1,
          'checklistItems.title': 1,
          'checklistItems.completed': 1,
          requirementId: 1,
          requirementIds: 1,
        },
        maxTimeMS: QUERY_TIMEOUT_MS,
      })
      .toArray();
    const taskIds = tasks.map((task) => idToString(task._id));
    if (!taskIds.length) return { tasks: [], results: [], evidences: [] };
    const taskFilter = { $in: taskIds.flatMap((id) => idFilter(id).$in) };
    const [results, evidenceRows, links] = await Promise.all([
      db
        .collection('task_results')
        .find(
          { projectId: project, taskId: taskFilter, status: { $in: ['PENDING', 'APPROVED'] } } as Filter<Document>,
          {
            projection: { _id: 0, taskId: 1, attempt: 1, status: 1, createdAt: 1, 'review.reviewedAt': 1 },
            maxTimeMS: QUERY_TIMEOUT_MS,
          },
        )
        .toArray(),
      db
        .collection('evidences')
        .find({ projectId: project, taskId: taskFilter } as Filter<Document>, {
          projection: { _id: 1, taskId: 1, status: 1 },
          maxTimeMS: QUERY_TIMEOUT_MS,
        })
        .toArray(),
      db
        .collection('requirement_evidence_links')
        .find({ projectId: project, taskId: taskFilter } as Filter<Document>, {
          projection: { _id: 0, requirementId: 1, taskId: 1, evidenceId: 1 },
          maxTimeMS: QUERY_TIMEOUT_MS,
        })
        .toArray(),
    ]);
    const evidences = evidenceRows.map(({ _id, ...evidence }) => evidence);
    const inactiveEvidence = new Set(
      evidenceRows
        .filter((evidence) => INACTIVE_EVIDENCE_STATUSES.has(String(evidence.status)))
        .map((evidence) => idToString(evidence._id)),
    );

    const requirementIdsByTask = new Map<string, string[]>();
    const addRequirement = (taskId: string, requirementId: unknown) => {
      if (!requirementId) return;
      const list = requirementIdsByTask.get(taskId) ?? [];
      const id = idToString(requirementId);
      if (!list.includes(id)) list.push(id);
      requirementIdsByTask.set(taskId, list);
    };
    for (const task of tasks) {
      const taskId = idToString(task._id);
      for (const id of [task.requirementId, ...(Array.isArray(task.requirementIds) ? task.requirementIds : [])]) {
        addRequirement(taskId, id);
      }
    }
    for (const link of links) {
      if (inactiveEvidence.has(idToString(link.evidenceId))) continue;
      addRequirement(idToString(link.taskId), link.requirementId);
    }

    const requirementIds = [...new Set([...requirementIdsByTask.values()].flat())];
    const requirements = requirementIds.length
      ? await db
          .collection('requirements')
          .find(
            {
              projectId: project,
              _id: { $in: requirementIds.flatMap((id) => idFilter(id).$in) },
              deletedAt: null,
            } as Filter<Document>,
            { projection: { _id: 1, code: 1, title: 1 }, maxTimeMS: QUERY_TIMEOUT_MS },
          )
          .toArray()
      : [];
    const requirementById = new Map(
      requirements.map((req) => [idToString(req._id), { code: req.code ?? null, title: req.title ?? '' }]),
    );
    const withRequirements = tasks.map(({ requirementId: _single, requirementIds: _many, ...task }) => {
      const linked = (requirementIdsByTask.get(idToString(task._id)) ?? [])
        .map((id) => requirementById.get(id))
        .filter((req): req is { code: string | null; title: string } => Boolean(req && req.title));
      return linked.length ? { ...task, linkedRequirements: linked } : task;
    });
    return { tasks: withRequirements, results, evidences };
  }
}
