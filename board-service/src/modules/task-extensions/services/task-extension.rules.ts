import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ProjectAccessContext } from '../../../common/access/project-access.types';
import { WorkTask } from '../../work-shared/work-task.repository';
import { canUpdateTasks, isManager } from '../../work-shared/work-policy';
import { ExtensionDecision, ExtensionStatus } from '../schemas/extension-request.schema';

export function assertCanRequestExtension(
  task: WorkTask,
  access: ProjectAccessContext,
  requestedDueDate: Date,
  now: Date,
): void {
  if (!canUpdateTasks(access)) throw new ForbiddenException('Bạn không có quyền cập nhật công việc trong dự án này');
  if (!task.assigneeIds.includes(access.userId)) {
    throw new ForbiddenException('Only the task assignee can request an extension');
  }
  if (task.status === 'DONE') throw new ConflictException('Task is already done');
  if (Number.isNaN(requestedDueDate.getTime())) throw new BadRequestException('requestedDueDate is invalid');
  if (requestedDueDate.getTime() <= now.getTime()) {
    throw new BadRequestException('Requested due date must be in the future');
  }
  if (task.dueDate && requestedDueDate.getTime() <= task.dueDate.getTime()) {
    throw new BadRequestException('Requested due date must be later than the current due date');
  }
}

export function assertCanDecideExtension(
  request: { status: ExtensionStatus; requestedBy: string },
  access: ProjectAccessContext,
  decision: ExtensionDecision,
  reason: string | undefined,
): void {
  if (!isManager(access)) throw new ForbiddenException('Only the Owner can decide extension requests');
  if (request.requestedBy === access.userId) {
    throw new ForbiddenException('You cannot decide your own extension request');
  }
  if (request.status !== ExtensionStatus.PENDING) {
    throw new ConflictException('Extension request was already decided or cancelled');
  }
  if (decision === ExtensionDecision.REJECTED && !reason?.trim()) {
    throw new BadRequestException('A reason is required when rejecting');
  }
}

export function assertCanCancelExtension(request: { status: ExtensionStatus; requestedBy: string }, access: ProjectAccessContext): void {
  if (request.requestedBy !== access.userId) {
    throw new ForbiddenException('Only the requester can cancel this extension request');
  }
  if (request.status !== ExtensionStatus.PENDING) {
    throw new ConflictException('Only pending extension requests can be cancelled');
  }
}
