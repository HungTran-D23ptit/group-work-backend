import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  canWrite,
  ProjectAccessContext,
  ProjectRole,
} from '../../../common/access/project-access.types';
import { EvidencePolicyMode } from '../../../common/clients/workspace.client';
import {
  TaskResultDecision,
  TaskResultStatus,
} from '../schemas/task-result.schema';
import { isDoneStatus } from '../../tasks/task.model';
import { TaskSnapshot } from './task-reference.service';

export interface EvidenceCandidate {
  id: string;
  taskId: string | null;
  status: string;
}

export interface SubmissionRuleInput {
  task: TaskSnapshot;
  access: ProjectAccessContext;
  hasPendingSubmission: boolean;
  blockedByTaskIds: string[];
  policyMode: EvidencePolicyMode;
  requestedEvidenceIds: string[];
  evidence: EvidenceCandidate[];
}

export interface ReviewRuleInput {
  status: TaskResultStatus;
  submittedBy: string;
  access: ProjectAccessContext;
  decision: TaskResultDecision;
  reason: string | null;
  allowSelfApproval?: boolean;
}

export interface ApprovalRuleInput {
  policyMode: EvidencePolicyMode;
  blockedByTaskIds: string[];
  evidenceStatuses: string[];
}

const SUBMITTABLE_EVIDENCE_STATUSES: ReadonlySet<string> = new Set([
  'SUBMITTED',
  'NEEDS_SUPPLEMENT',
  'APPROVED',
]);

export function assertSubmissionAllowed(input: SubmissionRuleInput): void {
  if (!canWrite(input.access.role)) {
    throw new ForbiddenException('Viewers cannot submit task results');
  }
  if (
    input.access.role === ProjectRole.MEMBER &&
    input.task.assigneeIds.length > 0 &&
    !input.task.assigneeIds.includes(input.access.userId)
  ) {
    throw new ForbiddenException(
      'Only an assignee of this task can submit its result',
    );
  }
  if (isDoneStatus(input.task.status)) {
    throw new ConflictException('This task is already done');
  }
  if (input.hasPendingSubmission) {
    throw new ConflictException(
      'This task already has a result waiting for review',
    );
  }

  const blockedBy = input.blockedByTaskIds;
  if (blockedBy.length > 0) {
    throw new ConflictException({
      code: 'TASK_DEPENDENCIES_UNMET',
      message: `All prerequisite tasks must be done first: ${blockedBy.join(', ')}`,
      blockedByTaskIds: blockedBy,
    });
  }

  if (
    input.policyMode === 'BEFORE_APPROVAL' &&
    input.requestedEvidenceIds.length === 0
  ) {
    throw new BadRequestException(
      'This project requires evidence to be attached before approval',
    );
  }

  const foundIds = new Set(input.evidence.map((evidence) => evidence.id));
  const missing = input.requestedEvidenceIds.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    throw new BadRequestException(
      `Evidence was not found in this project: ${missing.join(', ')}`,
    );
  }
  for (const evidence of input.evidence) {
    if (evidence.taskId !== input.task.id) {
      throw new BadRequestException(
        `Evidence ${evidence.id} is not attached to this task`,
      );
    }
    if (!SUBMITTABLE_EVIDENCE_STATUSES.has(evidence.status)) {
      throw new ConflictException(
        `Evidence ${evidence.id} was withdrawn or replaced`,
      );
    }
  }
}

export function assertReviewAllowed(input: ReviewRuleInput): void {
  const hasReviewPermission =
    input.access.role === ProjectRole.OWNER ||
    Boolean(input.access.permissions?.includes('result.review'));
  if (!hasReviewPermission) {
    throw new ForbiddenException(
      'Only a project Owner or a member with result.review permission can review results',
    );
  }
  if (input.submittedBy === input.access.userId && !input.allowSelfApproval) {
    throw new ForbiddenException('You cannot review your own task result');
  }
  if (input.status !== TaskResultStatus.PENDING) {
    throw new ConflictException('This result has already been reviewed');
  }
  if (
    input.decision === TaskResultDecision.CHANGES_REQUESTED &&
    !input.reason
  ) {
    throw new BadRequestException(
      'A reason is required when requesting changes',
    );
  }
}

export function assertApprovalAllowed(input: ApprovalRuleInput): void {
  const blockedBy = input.blockedByTaskIds;
  if (blockedBy.length > 0) {
    throw new ConflictException({
      code: 'TASK_DEPENDENCIES_UNMET',
      message: `A prerequisite task is no longer done: ${blockedBy.join(', ')}`,
      blockedByTaskIds: blockedBy,
    });
  }
  if (input.policyMode !== 'BEFORE_APPROVAL') {
    return;
  }
  if (input.evidenceStatuses.length === 0) {
    throw new ConflictException(
      'This project requires approved evidence before the task can be done',
    );
  }
  if (input.evidenceStatuses.some((status) => status !== 'APPROVED')) {
    throw new ConflictException(
      'All attached evidence must be approved before approving the task',
    );
  }
}
