import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  canWrite,
  ProjectAccessContext,
  ProjectRole,
} from '../../common/access/project-access.types';
import { idToString } from '../../common/utils/id-filter';
import { TaskRecord, taskAssignees, taskStatus } from './task.model';

export function assertTaskWriter(access: ProjectAccessContext): void {
  if (!canWrite(access.role))
    throw new ForbiddenException('Viewers cannot change tasks');
}

export function assertEditableTaskState(task: TaskRecord): void {
  if (!['TODO', 'IN_PROGRESS'].includes(taskStatus(task.status))) {
    throw new ConflictException({
      code: 'TASK_STATE_CONFLICT',
      message: 'Task must be TODO or IN_PROGRESS',
    });
  }
}

export function assertTaskEditor(task: TaskRecord, access: ProjectAccessContext): void {
  assertEditableTaskState(task);
  if (access.role === ProjectRole.OWNER) return;
  const assignees = taskAssignees(task);
  if (
    access.role !== ProjectRole.MEMBER ||
    !(assignees.includes(access.userId) ||
      (assignees.length === 0 && idToString(task.createdBy) === access.userId))
  ) {
    throw new ForbiddenException(
      'Members can only edit tasks they are assigned or created unassigned',
    );
  }
}
