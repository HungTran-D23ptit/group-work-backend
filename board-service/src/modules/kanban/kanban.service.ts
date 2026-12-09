import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ClientSession } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { canonicalId, idFilter, idToString, projectIdFilter } from '../../common/utils/id-filter';
import { ProjectAccessContext, ProjectRole } from '../../common/access/project-access.types';
import { TaskPlacementDto } from '../tasks/task.dto';
import { TASK_STATUS_GROUPS, taskViewStatus } from '../tasks/task.model';
import { assertTaskEditor, assertTaskWriter } from '../tasks/task-permissions';
import { toKanbanCard } from '../tasks/task-row';
import { TaskStore } from '../tasks/task-store.service';
import { TaskResultStatus } from '../task-results/schemas/task-result.schema';
import {
  CreateColumnDto,
  MAX_KANBAN_COLUMNS,
  RenameColumnDto,
  ReorderColumnsDto,
} from './kanban.dto';
import { KanbanBoard, KanbanColumn } from './kanban.model';
import { KanbanStore } from './kanban.store';

@Injectable()
export class KanbanService {
  constructor(
    private readonly tasks: TaskStore,
    private readonly kanban: KanbanStore,
  ) {}

  initBoard(projectId: string) {
    return this.tasks.transaction(projectId, async (session) => {
      const board = await this.kanban.ensureBoard(projectId, session);
      return {
        projectId: board._id,
        boardVersion: board.boardVersion,
        columns: board.columns,
      };
    });
  }

  board(projectId: string, limit = 30) {
    return this.tasks.snapshot(async (session) => {
      const board = await this.kanban.getBoard(projectId, session);
      const columns = [];
      for (const column of board.columns) {
        const taskCount = await this.kanban.count(projectId, board, column, session);
        const page = taskCount
          ? await this.cardPage(projectId, board, column, limit, null, session)
          : { cards: [], nextCursor: null };
        columns.push({ ...column, ...page, taskCount });
      }
      return {
        projectId: board._id,
        boardVersion: board.boardVersion,
        columns,
        unmappedTaskCount: await this.kanban.countUnmapped(projectId, board, session),
      };
    });
  }

  columnTasks(projectId: string, columnId: string, limit = 30, cursor?: string) {
    const after = this.readCursor(projectId, columnId, cursor);
    return this.tasks.snapshot(async (session) => {
      const board = await this.kanban.getBoard(projectId, session);
      const column = this.kanban.column(board, columnId);
      return { columnId, ...(await this.cardPage(projectId, board, column, limit, after, session)) };
    });
  }

  async createColumn(projectId: string, dto: CreateColumnDto) {
    return this.tasks.transaction(projectId, async (session) => {
      const board = await this.versionedBoard(projectId, dto.boardVersion, session);
      if (board.columns.length >= MAX_KANBAN_COLUMNS) {
        throw new ConflictException({
          code: 'KANBAN_COLUMN_LIMIT',
          message: `A board can have at most ${MAX_KANBAN_COLUMNS} columns`,
        });
      }
      this.assertUniqueName(board, dto.name);
      const column = { id: randomUUID(), name: dto.name, statusGroup: dto.statusGroup };
      board.columns.push(column);
      await this.save(board, session);
      return { column, boardVersion: board.boardVersion };
    });
  }

  async renameColumn(projectId: string, columnId: string, dto: RenameColumnDto) {
    return this.tasks.transaction(projectId, async (session) => {
      const board = await this.versionedBoard(projectId, dto.boardVersion, session);
      const column = this.kanban.column(board, columnId);
      this.assertUniqueName(board, dto.name, columnId);
      if (column.name !== dto.name) {
        column.name = dto.name;
        await this.save(board, session);
      }
      return { column, boardVersion: board.boardVersion };
    });
  }

  async reorderColumns(projectId: string, dto: ReorderColumnsDto) {
    return this.tasks.transaction(projectId, async (session) => {
      const board = await this.versionedBoard(projectId, dto.boardVersion, session);
      const columnsById = new Map(board.columns.map((column) => [column.id, column]));
      if (dto.columnIds.length !== columnsById.size ||
          !dto.columnIds.every((id) => columnsById.has(id))) {
        throw new BadRequestException('Send every current column ID exactly once');
      }
      const columns = dto.columnIds.map((id) => columnsById.get(id)!);
      if (columns.some((column, index) => column.id !== board.columns[index].id)) {
        for (const group of TASK_STATUS_GROUPS) {
          const oldDefault = board.columns.find(({ statusGroup }) => statusGroup === group)!;
          const newDefault = columns.find(({ statusGroup }) => statusGroup === group)!;
          if (newDefault.id !== oldDefault.id) {
            await this.kanban.materializeLegacy(projectId, board, oldDefault, session);
          }
        }
        board.columns = columns;
        await this.save(board, session);
      }
      return { columns: board.columns, boardVersion: board.boardVersion };
    });
  }

  async deleteColumn(projectId: string, columnId: string, version: number): Promise<void> {
    return this.tasks.transaction(projectId, async (session) => {
      const board = await this.versionedBoard(projectId, version, session);
      const column = this.kanban.column(board, columnId);
      if (await this.kanban.count(projectId, board, column, session)) {
        throw new ConflictException({
          code: 'COLUMN_NOT_EMPTY',
          message: 'Move all tasks out of this column before deleting it',
        });
      }
      if (!board.columns.some(({ id, statusGroup }) => id !== columnId && statusGroup === column.statusGroup)) {
        throw new ConflictException({
          code: 'LAST_COLUMN_IN_GROUP',
          message: 'Each status group must keep at least one column',
        });
      }
      board.columns = board.columns.filter(({ id }) => id !== columnId);
      await this.save(board, session);
    });
  }

  async moveTask(projectId: string, taskId: string, dto: TaskPlacementDto, access: ProjectAccessContext) {
    assertTaskWriter(access);
    return this.tasks.transaction(projectId, async (session) => {
      const task = await this.tasks.get(projectId, taskId, session);
      const from = taskViewStatus(task.status);
      if (access.role !== ProjectRole.OWNER) assertTaskEditor({ ...task, status: from }, access);
      this.tasks.assertVersion(task, dto.version);

      const board = await this.kanban.getBoard(projectId, session);
      const column = this.kanban.column(board, dto.targetColumnId);
      const to = column.statusGroup;
      const anchor = await this.kanban.assertAnchor(projectId, board, column, task, dto.beforeTaskId, session);
      if (from === to) {
        if (await this.kanban.alreadyPlaced(projectId, board, column, task, anchor, session)) {
          return toKanbanCard(task, board);
        }
      } else {
        if (to !== 'TODO') {
          const blockedByTaskIds = await this.tasks.blockedBy(projectId, task, session);
          if (blockedByTaskIds.length) throw new ConflictException({
            code: 'TASK_DEPENDENCIES_UNMET',
            message: 'Complete the prerequisite tasks before moving this card',
            blockedByTaskIds,
          });
        }
        if (from === 'IN_PROGRESS' && to === 'TODO') {
          const pending = await this.tasks.database.collection('task_results').findOne({
            projectId: projectIdFilter(projectId),
            taskId: idFilter(idToString(task._id)),
            status: TaskResultStatus.PENDING,
          }, { session, projection: { _id: 1 } });
          if (pending) this.stateConflict('Review the pending result before moving the task to To Do');
        } else if (from !== 'TODO' || to !== 'IN_PROGRESS') {
          this.requireWorkflow(from, to);
        }
      }

      await this.kanban.ensureBoard(projectId, session);
      const placement = await this.kanban.place(projectId, board, column, task, anchor, session);
      const current = await this.tasks.get(projectId, taskId, session);
      const moved = await this.tasks.change(projectId, current, {
        action: 'KANBAN_MOVED',
        actorId: access.userId,
        actorName: access.userName,
        fields: { ...placement, ...(from === to ? {} : { status: to }) },
      }, session);
      return toKanbanCard(moved, board);
    });
  }

  private requireWorkflow(from: string, to: string): never {
    if ((from === 'TODO' || from === 'IN_PROGRESS') && to === 'REVIEW') {
      throw new ConflictException({
        code: 'TASK_RESULT_SUBMISSION_REQUIRED',
        message: 'Submit a result to move this task into Review',
      });
    }
    if (from === 'REVIEW' && (to === 'DONE' || to === 'IN_PROGRESS')) {
      throw new ConflictException({
        code: 'TASK_RESULT_REVIEW_REQUIRED',
        message: 'Review the pending result to move this task out of Review',
      });
    }
    if (from === 'DONE' && to === 'IN_PROGRESS') {
      throw new ConflictException({
        code: 'TASK_REOPEN_REQUIRED',
        message: 'Reopen this task with a reason to move it into In Progress',
      });
    }
    this.stateConflict('This status change is not available by dragging the task');
  }

  private stateConflict(message: string): never {
    throw new ConflictException({ code: 'TASK_STATE_CONFLICT', message });
  }

  private async cardPage(
    projectId: string, board: KanbanBoard, column: KanbanColumn, limit: number,
    after: string | null, session: ClientSession,
  ) {
    const records = await this.kanban.cards(projectId, board, column, limit + 1, after, session);
    const cards = records.slice(0, limit).map((task) => toKanbanCard(task, board));
    const nextCursor = records.length > limit
      ? Buffer.from(JSON.stringify([board._id, column.id, cards[limit - 1].id])).toString('base64url')
      : null;
    return { cards, nextCursor };
  }

  private readCursor(projectId: string, columnId: string, cursor?: string): string | null {
    if (!cursor) return null;
    try {
      const decoded = Buffer.from(cursor, 'base64url');
      if (decoded.toString('base64url') !== cursor) throw new Error();
      const parts: unknown = JSON.parse(decoded.toString('utf8'));
      if (Array.isArray(parts) && parts.length === 3 && parts[0] === canonicalId(projectId) &&
          parts[1] === columnId && typeof parts[2] === 'string' && parts[2].length) {
        return parts[2];
      }
    } catch {
    }
    throw new BadRequestException('Invalid cursor for this Kanban column');
  }

  private async versionedBoard(projectId: string, expected: number, session: ClientSession) {
    const board = await this.kanban.getBoard(projectId, session);
    if (board.boardVersion !== expected) throw new ConflictException({
      code: 'KANBAN_VERSION_CONFLICT',
      message: 'The board has changed. Reload it and retry.',
      currentVersion: board.boardVersion,
    });
    return board;
  }

  private async save(board: KanbanBoard, session: ClientSession) {
    board.boardVersion++;
    await this.kanban.save(board, session);
  }

  private assertUniqueName(board: KanbanBoard, name: string, ignoreColumnId?: string): void {
    if (board.columns.some((column) => column.id !== ignoreColumnId && column.name.toLowerCase() === name.toLowerCase())) {
      throw new ConflictException({
        code: 'KANBAN_COLUMN_NAME_CONFLICT',
        message: 'A column already has this name',
      });
    }
  }
}
