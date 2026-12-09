import { idToString } from '../../common/utils/id-filter';
import { KanbanBoard, taskColumnId } from '../kanban/kanban.model';
import {
  TaskPriority,
  TaskRecord,
  taskAssignees,
  taskVersion,
  taskViewStatus,
} from './task.model';

export const TASK_ROW_FIELDS = {
  projectId: 1,
  code: 1,
  title: 1,
  status: 1,
  columnId: 1,
  position: 1,
  priority: 1,
  assigneeId: 1,
  assigneeIds: 1,
  labelIds: 1,
  startDate: 1,
  dueDate: 1,
  version: 1,
} as const;

export function toTaskRow(task: TaskRecord, board?: KanbanBoard) {
  return {
    id: idToString(task._id),
    projectId: idToString(task.projectId),
    code: task.code ?? null,
    title: task.title ?? null,
    status: taskViewStatus(task.status),
    columnId: taskColumnId(task, board),
    priority: task.priority ?? TaskPriority.MEDIUM,
    assigneeId: task.assigneeId ? idToString(task.assigneeId) : null,
    assigneeIds: taskAssignees(task),
    labelIds: task.labelIds ?? [],
    startDate: task.startDate ?? null,
    dueDate: task.dueDate ?? null,
    version: taskVersion(task),
  };
}

export function toKanbanCard(task: TaskRecord, board?: KanbanBoard) {
  return { ...toTaskRow(task, board), position: task.position ?? null };
}
