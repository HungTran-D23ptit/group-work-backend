import { BadRequestException, ConflictException } from '@nestjs/common';

export function formatRequirementCode(sequence: number): string {
  return `REQ-${String(sequence).padStart(3, '0')}`;
}

export function isAccepted(acceptance: { status?: string } | null | undefined): boolean {
  return typeof acceptance?.status === 'string' && acceptance.status.toUpperCase() === 'ACCEPTED';
}

export function assertCanEditRequirement(requirement: { acceptance?: { status?: string } | null }, changes: object): void {
  if (!Object.keys(changes).length) throw new BadRequestException('Nothing to update');
  if (isAccepted(requirement.acceptance)) {
    throw new ConflictException('Requirement was already accepted and can no longer be edited');
  }
}

export function assertCanDeleteRequirement(evidenceLinkCount: number): void {
  if (evidenceLinkCount > 0) {
    throw new ConflictException('Requirement still has linked evidence; remove the links first');
  }
}
