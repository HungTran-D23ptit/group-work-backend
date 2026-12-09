import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ClientSession, Filter } from 'mongodb';
import { canonicalId, idFilter, idToString, projectIdFilter } from '../../common/utils/id-filter';
import { TaskRecord, TaskStatusGroup, taskStatusFilter } from '../tasks/task.model';
import { TASK_ROW_FIELDS } from '../tasks/task-row';
import { TaskStore } from '../tasks/task-store.service';
import { defaultBoard, KanbanBoard, KanbanColumn, KanbanTarget, taskColumnId } from './kanban.model';

const STEP = 1024;
const BATCH = 100;
const CARD_ORDER = { position: 1, code: 1, _id: 1 } as const;
type Position = { columnId: string; position: number };

@Injectable()
export class KanbanStore {
  constructor(private readonly store: TaskStore) {}

  private get boards() {
    return this.store.database.collection<KanbanBoard>('project_kanban');
  }

  async getBoard(projectId: string, session: ClientSession): Promise<KanbanBoard> {
    const _id = canonicalId(projectId);
    return (await this.boards.findOne({ _id }, { session })) ?? defaultBoard(_id);
  }

  async ensureBoard(projectId: string, session: ClientSession): Promise<KanbanBoard> {
    const _id = canonicalId(projectId);
    const saved = await this.boards.findOne({ _id }, { session });
    if (saved) return saved;
    const board = defaultBoard(_id);
    await this.boards.insertOne(board, { session });
    return board;
  }

  async save(board: KanbanBoard, session: ClientSession): Promise<void> {
    await this.boards.replaceOne({ _id: board._id }, board, { upsert: true, session });
  }

  async boardsFor(projectIds: string[], session: ClientSession): Promise<Map<string, KanbanBoard>> {
    const ids = [...new Set(projectIds.map(canonicalId))];
    const saved = await this.boards.find({ _id: { $in: ids } }, { session }).toArray();
    const boards = new Map(ids.map((id) => [id, defaultBoard(id)]));
    for (const board of saved) boards.set(board._id, board);
    return boards;
  }

  column(board: KanbanBoard, columnId: string): KanbanColumn {
    const column = board.columns.find(({ id }) => id === columnId);
    if (!column) throw new NotFoundException({
      code: 'KANBAN_COLUMN_NOT_FOUND',
      message: 'The Kanban column was not found in this project',
    });
    return column;
  }

  private projectScope(projectId: string): Filter<TaskRecord> {
    return { projectId: projectIdFilter(projectId), deletedAt: null };
  }

  private columnScope(projectId: string, board: KanbanBoard, column: KanbanColumn): Filter<TaskRecord> {
    const scope = this.projectScope(projectId);
    const placed = { columnId: column.id, position: { $ne: null } };
    const first = board.columns.find(({ statusGroup }) => statusGroup === column.statusGroup);
    return first?.id === column.id
      ? { ...scope, $or: [placed, this.legacyScope(column)] }
      : { ...scope, ...placed };
  }

  private legacyScope(column: KanbanColumn): Filter<TaskRecord> {
    return { position: null, status: { $in: taskStatusFilter(column.statusGroup) } };
  }

  count(projectId: string, board: KanbanBoard, column: KanbanColumn, session: ClientSession) {
    return this.store.tasks.countDocuments(this.columnScope(projectId, board, column), { session });
  }

  countUnmapped(projectId: string, board: KanbanBoard, session: ClientSession) {
    const known = [...new Set(board.columns.map(({ statusGroup }) => statusGroup))];
    return this.store.tasks.countDocuments({
      ...this.projectScope(projectId),
      position: null,
      status: { $nin: known.flatMap((group) => taskStatusFilter(group)) },
    }, { session });
  }

  async cards(
    projectId: string,
    board: KanbanBoard,
    column: KanbanColumn,
    limit: number,
    afterTaskId: string | null,
    session: ClientSession,
  ): Promise<TaskRecord[]> {
    const scope = this.columnScope(projectId, board, column);
    const after = afterTaskId == null ? null : await this.store.tasks.findOne(
      { ...scope, _id: idFilter(afterTaskId) },
      { session, projection: { code: 1, position: 1 } },
    );
    if (afterTaskId != null && !after) {
      throw new ConflictException({
        code: 'KANBAN_CURSOR_CONFLICT',
        message: 'The card used by this cursor has moved or been deleted. Reload the column.',
      });
    }
    return this.store.tasks.find(
      after ? { ...scope, $expr: this.after(after) } : scope,
      { session, projection: TASK_ROW_FIELDS },
    ).sort(CARD_ORDER).limit(limit).toArray();
  }

  private after(task: TaskRecord) {
    const position = { $ifNull: ['$position', null] };
    const code = { $ifNull: ['$code', null] };
    const anchorPosition = task.position ?? null;
    const anchorCode = { $literal: task.code ?? null };
    return { $or: [
      { $gt: [position, anchorPosition] },
      { $and: [
        { $eq: [position, anchorPosition] },
        { $or: [
          { $gt: [code, anchorCode] },
          { $and: [{ $eq: [code, anchorCode] }, { $gt: ['$_id', { $literal: task._id }] }] },
        ] },
      ] },
    ] };
  }

  async assertAnchor(
    projectId: string,
    board: KanbanBoard,
    column: KanbanColumn,
    task: TaskRecord,
    beforeTaskId: string | null,
    session: ClientSession,
  ): Promise<TaskRecord | null> {
    if (beforeTaskId === null) return null;
    const anchor = await this.store.tasks.findOne(
      { ...this.columnScope(projectId, board, column), _id: idFilter(beforeTaskId) },
      { session, projection: { code: 1, position: 1 } },
    );
    if (!anchor || idToString(anchor._id) === idToString(task._id)) {
      throw new ConflictException({
        code: 'KANBAN_ANCHOR_CONFLICT',
        message: 'The next card must be another card in the destination column. Reload the column.',
      });
    }
    return anchor;
  }

  async alreadyPlaced(
    projectId: string,
    board: KanbanBoard,
    column: KanbanColumn,
    task: TaskRecord,
    anchor: TaskRecord | null,
    session: ClientSession,
  ): Promise<boolean> {
    if (taskColumnId(task, board) !== column.id) return false;
    const next = await this.store.tasks.findOne(
      { ...this.columnScope(projectId, board, column), $expr: this.after(task) },
      { session, sort: CARD_ORDER, projection: { _id: 1 } },
    );
    if (!next || !anchor) return next === null && anchor === null;
    return idToString(next._id) === idToString(anchor._id);
  }

  async forStatus(
    projectId: string,
    status: TaskStatusGroup,
    session: ClientSession,
    task?: TaskRecord,
    target?: KanbanTarget,
  ): Promise<Position> {
    const board = await this.ensureBoard(projectId, session);
    const column = target
      ? this.column(board, target.targetColumnId)
      : board.columns.find(({ statusGroup }) => statusGroup === status)!;
    if (column.statusGroup !== status) {
      throw new ConflictException({
        code: 'KANBAN_COLUMN_STATUS_CONFLICT',
        message: `Select a Kanban column in the ${status} group`,
      });
    }
    const anchor = target && task
      ? await this.assertAnchor(projectId, board, column, task, target.beforeTaskId, session)
      : null;
    return this.place(projectId, board, column, task, anchor, session);
  }

  async place(
    projectId: string,
    board: KanbanBoard,
    column: KanbanColumn,
    task: TaskRecord | undefined,
    anchor: TaskRecord | null,
    session: ClientSession,
  ): Promise<Position> {
    if (anchor) await this.materializeLegacy(projectId, board, column, session);
    const scope = { ...this.projectScope(projectId), columnId: column.id };
    const allocate = async () => {
      const next = anchor ? await this.store.tasks.findOne(
        { ...scope, _id: anchor._id }, { session, projection: { position: 1 } },
      ) : null;
      const previous = await this.store.tasks.findOne(
        {
          ...scope,
          ...(task ? { _id: { $ne: task._id } } : {}),
          position: { $ne: null, ...(next ? { $lt: next.position! } : {}) },
        },
        { session, sort: { position: -1 }, projection: { position: 1 } },
      );
      if (!next) return (previous?.position ?? 0) + STEP;
      if (!previous) return next.position! - STEP;
      const gap = next.position! - previous.position!;
      return gap > 1 ? previous.position! + Math.floor(gap / 2) : null;
    };
    let position = await allocate();
    if (position === null) {
      await this.reindex(scope, session);
      position = await allocate();
      if (position === null) throw new Error('Kanban positions could not be spaced');
    }
    return { columnId: column.id, position };
  }

  async materializeLegacy(
    projectId: string,
    board: KanbanBoard,
    column: KanbanColumn,
    session: ClientSession,
  ): Promise<void> {
    const first = board.columns.find(({ statusGroup }) => statusGroup === column.statusGroup);
    if (first?.id !== column.id) return;
    const project = this.projectScope(projectId);
    const legacy = { ...project, ...this.legacyScope(column) };
    const count = await this.store.tasks.countDocuments(legacy, { session });
    if (!count) return;
    const head = await this.store.tasks.findOne(
      { ...project, columnId: column.id, position: { $ne: null } },
      { session, sort: { position: 1 }, projection: { position: 1 } },
    );
    let position = (head?.position ?? STEP) - count * STEP;
    for (let remaining = count; remaining > 0;) {
      const tasks = await this.store.tasks.find(legacy, {
        session,
        projection: { _id: 1 },
        sort: { code: 1, _id: 1 },
        limit: BATCH,
        batchSize: BATCH,
        singleBatch: true,
      }).toArray();
      await this.store.tasks.bulkWrite(tasks.map(({ _id }) => {
        const update = { $set: { columnId: column.id, position } };
        position += STEP;
        return { updateOne: { filter: { ...legacy, _id }, update } };
      }), { session });
      remaining -= tasks.length;
    }
  }

  private async reindex(scope: Filter<TaskRecord>, session: ClientSession): Promise<void> {
    const ids: TaskRecord['_id'][] = [];
    let lastPosition: number | null = null;
    for (;;) {
      const batch: TaskRecord[] = await this.store.tasks.find({
        ...scope,
        position: { $ne: null, ...(lastPosition === null ? {} : { $gt: lastPosition }) },
      }, {
        session,
        projection: { position: 1 },
        sort: { position: 1 },
        limit: BATCH,
        batchSize: BATCH,
        singleBatch: true,
      }).toArray();
      ids.push(...batch.map(({ _id }) => _id));
      if (batch.length < BATCH) break;
      lastPosition = batch[batch.length - 1].position!;
    }
    for (let offset = 0; offset < ids.length; offset += BATCH) {
      await this.store.tasks.bulkWrite(ids.slice(offset, offset + BATCH).map((_id, index) => ({
        updateOne: {
          filter: { ...scope, _id },
          update: { $set: { position: (offset + index + 1) * STEP } },
        },
      })), { session });
    }
  }
}
