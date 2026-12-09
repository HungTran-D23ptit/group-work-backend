import { ForbiddenException } from '@nestjs/common';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { WorkTask } from '../../work-shared/work-task.repository';
import { canUpdateTasks, isManager } from '../../work-shared/work-policy';

export function assertCanReportBlocker(task: WorkTask, access: ProjectAccessContext): void {
  if (!canUpdateTasks(access)) throw new ForbiddenException('Bạn không có quyền cập nhật công việc trong dự án này');
  if (!isManager(access) && !task.assigneeIds.includes(access.userId)) {
    throw new ForbiddenException('Only the Owner or the task assignee can report a blocker');
  }
}

export function assertCanResolveBlocker(
  task: WorkTask,
  blocker: { createdBy: string },
  access: ProjectAccessContext,
): void {
  if (!canUpdateTasks(access)) throw new ForbiddenException('Bạn không có quyền cập nhật công việc trong dự án này');
  if (isManager(access) || blocker.createdBy === access.userId || task.assigneeIds.includes(access.userId)) return;
  throw new ForbiddenException('Only the Owner, the reporter or the task assignee can resolve this blocker');
}
