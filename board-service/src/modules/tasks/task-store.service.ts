import {
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Filter, MongoServerError } from 'mongodb';
import { Connection } from 'mongoose';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { canonicalId, idFilter, idToString, projectIdFilter } from '../../common/utils/id-filter';
import { ActivityPublisherService } from '../../common/services/activity-publisher.service';
import {
  isDoneStatus,
  TaskAction,
  TaskChanges,
  taskDependencies,
  TaskHistoryRecord,
  TaskRecord,
  taskVersion,
} from './task.model';

const TASK_ACTIVITY: Partial<Record<TaskAction, { action: string; summary: string }>> = {
  CREATED: { action: 'TASK_CREATED', summary: 'Created a task' },
  ASSIGNED: { action: 'TASK_ASSIGNED', summary: 'Assigned a task' },
  REASSIGNED: { action: 'TASK_REASSIGNED', summary: 'Reassigned a task' },
  KANBAN_MOVED: { action: 'TASK_MOVED', summary: 'Moved a task on the board' },
};

const CODE_MISSING: Filter<TaskRecord> = { code: { $in: [null, ''] } };
const LABEL_DETACH_BATCH_SIZE = 100;

@Injectable()
export class TaskStore implements OnModuleInit {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly activity: ActivityPublisherService,
  ) {}

  get tasks() {
    return this.connection.db!.collection<TaskRecord>('tasks');
  }
  get history() {
    return this.connection.db!.collection<TaskHistoryRecord>('task_history');
  }
  get database() {
    return this.connection.db!;
  }
  get reports() {
    return this.connection
      .getClient()
      .db(process.env.TASK_REPORTS_DB || 'groupwork_analytics')
      .collection('reports');
  }

  private get counters() {
    return this.database.collection<{ _id: string; value: number }>(
      'task_counters',
    );
  }

  private get locks() {
    return this.database.collection<{ _id: string; revision: number }>(
      'task_project_locks',
    );
  }

  async onModuleInit(): Promise<void> {
    await this.tasks.createIndex(
      { code: 1 },
      {
        name: 'unique_task_code',
        unique: true,
        partialFilterExpression: { code: { $gt: '' } },
      },
    );
    await this.tasks.createIndex({ projectId: 1, deletedAt: 1, dueDate: 1 });
    await this.tasks.createIndex({ projectId: 1, deletedAt: 1, code: 1, _id: 1 });
    await this.tasks.createIndex({ projectId: 1, deletedAt: 1, labelIds: 1 });
    await this.tasks.createIndex({ projectId: 1, deletedAt: 1, columnId: 1, position: 1, _id: 1 });
    await this.tasks.createIndex({
      projectId: 1,
      deletedAt: 1,
      dependsOnTaskIds: 1,
    });
    await this.history.createIndex(
      { projectId: 1, taskId: 1, version: -1 },
      { unique: true },
    );

    let highestCode = 0;
    const codedTasks = this.tasks.find(
      { code: /^TASK-[0-9]+$/ },
      { projection: { code: 1 } },
    );
    for await (const task of codedTasks) {
      const sequence = Number(task.code!.slice(5));
      if (!Number.isSafeInteger(sequence))
        throw new Error(`Invalid task code ${task.code}`);
      highestCode = Math.max(highestCode, sequence);
    }
    await this.counters.updateOne(
      { _id: 'task-code' },
      { $max: { value: highestCode } },
      { upsert: true },
    );
    for await (const task of this.tasks.find(CODE_MISSING, {
      projection: { _id: 1 },
    })) {
      const code = await this.nextCode();
      await this.tasks.updateOne(
        { _id: task._id, ...CODE_MISSING },
        { $set: { code } },
      );
    }
    await this.tasks.updateMany({ version: null }, { $set: { version: 1 } });
  }

  async nextCode(): Promise<string> {
    const counter = await this.counters.findOneAndUpdate(
      { _id: 'task-code', value: { $lt: Number.MAX_SAFE_INTEGER } },
      { $inc: { value: 1 } },
      { returnDocument: 'after' },
    );
    if (!counter)
      throw new ServiceUnavailableException(
        'Task code sequence is unavailable',
      );
    return `TASK-${String(counter.value).padStart(6, '0')}`;
  }

  async transaction<T>(
    projectId: string,
    run: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const lockId = canonicalId(projectId);
    try {
      await this.locks.updateOne(
        { _id: lockId },
        { $setOnInsert: { revision: 0 } },
        { upsert: true, timeoutMS: 400 },
      );
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000))
        this.throwDatabaseError(error);
    }
    try {
      return await this.connection.getClient().withSession((session) =>
        session.withTransaction(
          async () => {
            await this.locks.updateOne(
              { _id: lockId },
              { $inc: { revision: 1 } },
              { session },
            );
            return run(session);
          },
          {
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
            timeoutMS: 2500,
          },
        ),
      );
    } catch (error) {
      this.throwDatabaseError(error);
    }
  }

  snapshot<T>(read: (session: ClientSession) => Promise<T>): Promise<T> {
    return this.connection.getClient().withSession({ snapshot: true }, read);
  }

  private throwDatabaseError(error: unknown): never {
    if (
      error instanceof MongoServerError &&
      [13, 20].includes(Number(error.code))
    ) {
      throw new ServiceUnavailableException(
        'The task database transaction is unavailable',
        { cause: error },
      );
    }
    throw error;
  }

  async get(
    projectId: string,
    taskId: string,
    session?: ClientSession,
    includeDeleted = false,
  ): Promise<TaskRecord> {
    const filter: Filter<TaskRecord> = {
      _id: idFilter(taskId),
      projectId: projectIdFilter(projectId),
    };
    if (!includeDeleted) filter.deletedAt = null;
    const task = await this.tasks.findOne(filter, { session, maxTimeMS: 1200 });
    if (!task)
      throw new NotFoundException('Task was not found in this project');
    return task;
  }

  async blockedBy(
    projectId: string,
    task: TaskRecord,
    session?: ClientSession,
  ): Promise<string[]> {
    const dependencyIds = taskDependencies(task);
    if (!dependencyIds.length) return [];
    const completed = await this.tasks
      .find(
        {
          projectId: projectIdFilter(projectId),
          deletedAt: null,
          _id: { $in: dependencyIds.flatMap((id) => projectIdFilter(id).$in) },
        },
        { projection: { status: 1 }, session },
      )
      .toArray();
    const done = new Set(
      completed
        .filter((record) => isDoneStatus(record.status))
        .map((record) => canonicalId(idToString(record._id))),
    );
    return dependencyIds.filter((id) => !done.has(canonicalId(id)));
  }

  assertVersion(task: TaskRecord, expected: number): void {
    if (taskVersion(task) !== expected) {
      throw new ConflictException({
        code: 'TASK_VERSION_CONFLICT',
        message: 'The task has changed. Reload it and retry.',
        currentVersion: taskVersion(task),
      });
    }
  }

  async record(
    task: TaskRecord,
    action: TaskAction,
    actorId: string,
    occurredAt: Date,
    changes: TaskChanges,
    session: ClientSession,
    reason: string | null = null,
    actorName: string | null = null,
  ): Promise<void> {
    const entry = this.historyEntry(task, action, actorId, occurredAt, changes, reason);
    await this.history.insertOne(entry, { session });
    const activity = TASK_ACTIVITY[action];
    if (activity) {
      const projectId = canonicalId(entry.projectId);
      const eventId = createHash('sha256')
        .update(JSON.stringify([projectId, entry.taskId, entry.version]))
        .digest('hex');
      await this.activity.queue({
        eventId,
        ...activity,
        source: 'WORK',
        projectId,
        actorId,
        actorName: actorName?.slice(0, 120) ?? null,
        entityType: 'TASK',
        entityId: entry.taskId,
        occurredAt: occurredAt.toISOString(),
        metadata: { code: task.code ?? null, version: entry.version },
      }, session);
    }
  }

  async detachLabel(
    projectId: string,
    labelId: string,
    actorId: string,
    session: ClientSession,
  ): Promise<void> {
    const scope: Filter<TaskRecord> = {
      projectId: projectIdFilter(projectId),
      deletedAt: null,
    };
    const now = new Date();
    while (true) {
      const tasks = await this.tasks.find(
        { ...scope, labelIds: labelId },
        {
          session,
          projection: { projectId: 1, version: 1, labelIds: 1 },
          limit: LABEL_DETACH_BATCH_SIZE,
          batchSize: LABEL_DETACH_BATCH_SIZE,
          singleBatch: true,
        },
      ).toArray();
      if (!tasks.length) return;

      const changes = tasks.map((task) => ({
        task,
        labelIds: task.labelIds!.filter((id) => id !== labelId),
        version: taskVersion(task) + 1,
      }));
      const { matchedCount } = await this.tasks.bulkWrite(
        changes.map(({ task, labelIds, version }) => ({
          updateOne: {
            filter: { ...scope, _id: task._id, version: task.version ?? null },
            update: { $set: { labelIds, version, updatedAt: now } },
          },
        })),
        { session },
      );
      if (matchedCount !== tasks.length) {
        throw new ConflictException('A task changed while removing the label');
      }

      await this.history.insertMany(
        changes.map(({ task, labelIds, version }) =>
          this.historyEntry({ ...task, version }, 'LABEL_REMOVED', actorId, now, {
            labelIds: { before: task.labelIds, after: labelIds },
          }),
        ),
        { session },
      );
    }
  }

  private historyEntry(
    task: TaskRecord,
    action: TaskAction,
    actorId: string,
    occurredAt: Date,
    changes: TaskChanges,
    reason: string | null = null,
  ): TaskHistoryRecord {
    return {
      projectId: idToString(task.projectId),
      taskId: idToString(task._id),
      version: taskVersion(task),
      action,
      actorId,
      occurredAt,
      changes,
      reason,
    };
  }

  async change(
    projectId: string,
    task: TaskRecord,
    event: {
      action: TaskAction;
      actorId: string;
      actorName?: string | null;
      reason?: string | null;
      occurredAt?: Date;
      fields?: Partial<TaskRecord>;
      references?: TaskChanges;
      removeLegacyAssignees?: boolean;
    },
    session: ClientSession,
  ): Promise<TaskRecord> {
    const fields = event.fields ?? {};
    const changes: TaskChanges = { ...event.references };
    for (const [key, after] of Object.entries(fields)) {
      const before = task[key] ?? null;
      if (!isDeepStrictEqual(before, after)) changes[key] = { before, after };
    }
    if (event.removeLegacyAssignees && task.assigneeIds !== undefined) {
      changes.assigneeIds = { before: task.assigneeIds, after: null };
    }
    if (!Object.keys(changes).length) return task;
    const occurredAt = event.occurredAt ?? new Date();
    const filter: Filter<TaskRecord> = {
      _id: task._id,
      projectId: projectIdFilter(projectId),
      deletedAt: null,
      version: task.version ?? null,
    };
    const updated = await this.tasks.findOneAndUpdate(
      filter,
      {
        $set: {
          ...fields,
          updatedAt: occurredAt,
          ...(task.version == null ? { version: 2 } : {}),
        },
        ...(task.version == null ? {} : { $inc: { version: 1 } }),
        ...(event.removeLegacyAssignees ? { $unset: { assigneeIds: '' } } : {}),
      },
      { session, returnDocument: 'after' },
    );
    if (!updated) {
      const current = await this.get(projectId, idToString(task._id), session);
      this.assertVersion(current, taskVersion(task));
      throw new ConflictException('The task changed while saving');
    }
    await this.record(
      updated,
      event.action,
      event.actorId,
      occurredAt,
      changes,
      session,
      event.reason,
      event.actorName,
    );
    return updated;
  }
}
