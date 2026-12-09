import { TaskRecord, TaskStatusGroup, taskViewStatus } from '../tasks/task.model';

export interface KanbanColumn {
  id: string;
  name: string;
  statusGroup: TaskStatusGroup;
}

export interface KanbanBoard {
  _id: string;
  boardVersion: number;
  columns: KanbanColumn[];
}

export interface KanbanTarget {
  targetColumnId: string;
  beforeTaskId: string | null;
}

export function defaultBoard(projectId: string): KanbanBoard {
  return {
    _id: projectId,
    boardVersion: 1,
    columns: [
      { id: 'column-todo', name: 'To Do', statusGroup: 'TODO' },
      { id: 'column-in-progress', name: 'In Progress', statusGroup: 'IN_PROGRESS' },
      { id: 'column-review', name: 'Review', statusGroup: 'REVIEW' },
      { id: 'column-done', name: 'Done', statusGroup: 'DONE' },
    ],
  };
}

export function taskColumnId(task: TaskRecord, board?: KanbanBoard): string | null {
  if (task.position != null) return task.columnId ?? null;
  const status = taskViewStatus(task.status);
  return board?.columns.find((column) => column.statusGroup === status)?.id ?? null;
}
