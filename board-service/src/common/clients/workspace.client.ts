import {
  ForbiddenException,
  GatewayTimeoutException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { AxiosRequestConfig } from 'axios';
import { firstValueFrom } from 'rxjs';
import { isProjectRole, ProjectRole } from '../access/project-access.types';
import {
  isAxiosError,
  isTransientError,
  toInfrastructureException,
  withRetry,
} from '../http/resilient-request';

export type EvidencePolicyMode =
  | 'OPTIONAL'
  | 'BEFORE_APPROVAL'
  | 'SUPPLEMENT_AFTER_APPROVAL';

export interface EvidencePolicy {
  mode: EvidencePolicyMode;
  supplementDeadlineHours?: number;
  requireOwnerApproval?: boolean;
  allowSelfApproval?: boolean;
}

interface MembershipResponse {
  userId?: unknown;
  role?: unknown;
  roleName?: unknown;
  permissions?: unknown;
  projectStatus?: unknown;
}

interface ProjectMembersResponse {
  members?: unknown;
}

interface EvidencePolicyResponse {
  mode?: unknown;
  supplementDeadlineHours?: unknown;
  requireOwnerApproval?: unknown;
  allowSelfApproval?: unknown;
}

interface WorkspaceProjectsResponse {
  userId?: unknown;
  projectIds?: unknown;
}

interface ResponseEnvelope<T> {
  data?: T;
}

@Injectable()
export class WorkspaceClient {
  private readonly baseUrl = (
    process.env.WORKSPACE_SERVICE_URL || 'http://localhost:3001'
  ).replace(/\/+$/, '');

  constructor(private readonly httpService: HttpService) {}

  async getProjectMembership(
    projectId: string,
    userId: string,
    authorization: string,
    includeProjectStatus = false,
    requireExistingProject = false,
  ): Promise<{
    userId: string;
    role: ProjectRole;
    roleName?: string;
    permissions: string[];
    projectStatus?: string | null;
  }> {
    const query = new URLSearchParams();
    if (includeProjectStatus) query.set('includeProjectStatus', 'true');
    if (requireExistingProject) query.set('requireExistingProject', 'true');
    const url = `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/members/me${query.size ? `?${query}` : ''}`;
    const response = await this.get<MembershipResponse>(url, authorization, true);
    const membership = this.readEnvelope(response);
    if (typeof membership?.userId !== 'string') {
      throw new ServiceUnavailableException(
        'Workspace response is missing the authenticated user ID',
      );
    }
    if (membership.userId !== userId) {
      throw new UnauthorizedException(
        'Gateway user ID does not match the authenticated Workspace user',
      );
    }
    const role = membership.role;
    const normalizedRole =
      typeof role === 'string' ? role.toUpperCase() : role;

    if (!isProjectRole(normalizedRole)) {
      throw new ServiceUnavailableException(
        'Workspace returned an invalid project membership role',
      );
    }
    const permissions = Array.isArray(membership.permissions)
      ? membership.permissions.filter((p): p is string => typeof p === 'string')
      : [];
    const roleName =
      typeof membership.roleName === 'string' ? membership.roleName : undefined;

    if (!includeProjectStatus) {
      return {
        userId: membership.userId,
        role: normalizedRole,
        roleName,
        permissions,
      };
    }
    const { projectStatus } = membership;
    if (projectStatus !== null &&
        (typeof projectStatus !== 'string' || !projectStatus.trim())) {
      throw new ServiceUnavailableException('Workspace returned an invalid project status');
    }
    return {
      userId: membership.userId,
      role: normalizedRole,
      roleName,
      permissions,
      projectStatus,
    };
  }

  async getEvidencePolicy(
    projectId: string,
    authorization: string,
  ): Promise<EvidencePolicy> {
    const url = `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/policies/evidence`;
    const response = await this.get<EvidencePolicyResponse>(
      url,
      authorization,
      false,
    );
    const policy = this.readEnvelope(response);

    if (
      policy.mode !== 'OPTIONAL' &&
      policy.mode !== 'BEFORE_APPROVAL' &&
      policy.mode !== 'SUPPLEMENT_AFTER_APPROVAL'
    ) {
      throw new ServiceUnavailableException(
        'Workspace returned an invalid evidence policy',
      );
    }

    if (
      policy.mode === 'SUPPLEMENT_AFTER_APPROVAL' &&
      (typeof policy.supplementDeadlineHours !== 'number' ||
        !Number.isFinite(policy.supplementDeadlineHours) ||
        policy.supplementDeadlineHours <= 0)
    ) {
      throw new ServiceUnavailableException(
        'Workspace evidence policy is missing a valid supplement deadline',
      );
    }

    return {
      mode: policy.mode,
      supplementDeadlineHours: policy.supplementDeadlineHours as
        | number
        | undefined,
      requireOwnerApproval:
        typeof policy.requireOwnerApproval === 'boolean'
          ? policy.requireOwnerApproval
          : true,
      allowSelfApproval:
        typeof policy.allowSelfApproval === 'boolean'
          ? policy.allowSelfApproval
          : false,
    };
  }

  async getAssigneeRole(projectId: string, assigneeId: string, authorization: string): Promise<ProjectRole> {
    const url = `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/members/by-user/${encodeURIComponent(assigneeId)}`;
    const membership = this.readEnvelope(await this.get<MembershipResponse>(url, authorization, 'assignee'));
    if (membership.userId !== assigneeId || !isProjectRole(membership.role)) {
      throw new ServiceUnavailableException('Workspace returned an invalid assignee membership');
    }
    return membership.role;
  }

  async getProjectMembers(projectId: string, authorization: string): Promise<{ userId: string; role: ProjectRole }[]> {
    const url = `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/members`;
    const response = this.readEnvelope(await this.get<ProjectMembersResponse>(url, authorization, 'members'));
    if (!Array.isArray(response?.members)) {
      throw new ServiceUnavailableException('Workspace returned an invalid project membership list');
    }
    return response.members.map((member: MembershipResponse | null) => {
      if (typeof member?.userId !== 'string' || !member.userId || !isProjectRole(member.role)) {
        throw new ServiceUnavailableException('Workspace returned an invalid project member');
      }
      return { userId: member.userId, role: member.role };
    });
  }

  async getMyProjects(authorization: string, workspaceId?: string): Promise<{ userId: string; projectIds: string[] }> {
    const workspacePath = workspaceId === undefined ? '' : `/${encodeURIComponent(workspaceId)}`;
    const url = `${this.baseUrl}/workspaces${workspacePath}/projects/mine`;
    const projects = this.readEnvelope(await this.get<WorkspaceProjectsResponse>(url, authorization, 'projects'));
    if (typeof projects?.userId !== 'string' || !projects.userId ||
        !Array.isArray(projects.projectIds) ||
        projects.projectIds.some((id) => typeof id !== 'string' || !id)) {
      throw new ServiceUnavailableException('Workspace returned an invalid project list');
    }
    return { userId: projects.userId, projectIds: projects.projectIds };
  }

  private async get<T>(
    url: string,
    authorization: string,
    membershipRequest: boolean | 'assignee' | 'projects' | 'members',
  ): Promise<T> {
    const signal = AbortSignal.timeout(1500);
    const config: AxiosRequestConfig = {
      headers: { Authorization: authorization },
      timeout: 1500,
      signal,
    };

    try {
      const response = await withRetry(
        () => firstValueFrom(this.httpService.get<T>(url, config)),
        undefined,
        (error) => !signal.aborted && isTransientError(error),
      );
      return response.data;
    } catch (error: unknown) {
      if (signal.aborted) throw new GatewayTimeoutException('Workspace timed out');
      this.throwWorkspaceError(error, membershipRequest);
    }
  }

  private readEnvelope<T>(response: T | ResponseEnvelope<T>): T {
    if (
      typeof response === 'object' &&
      response !== null &&
      'data' in response &&
      response.data !== undefined
    ) {
      return response.data;
    }
    return response as T;
  }

  private throwWorkspaceError(
    error: unknown,
    membershipRequest: boolean | 'assignee' | 'projects' | 'members',
  ): never {
    if (!isAxiosError(error)) {
      throw new ServiceUnavailableException(
        'Unable to communicate with Workspace service',
      );
    }

    const status = error.response?.status;
    if (status === 401) {
      throw new UnauthorizedException('Workspace rejected the access token');
    }
    if (membershipRequest === 'projects') {
      if (status === 403) throw new ForbiddenException('You cannot access this workspace');
      if (status === 404) throw new ServiceUnavailableException('Workspace project lookup is unavailable');
    }
    if (membershipRequest === 'members' && status === 404) {
      throw new ServiceUnavailableException('Workspace project membership list is unavailable');
    }
    if (membershipRequest === 'assignee' && status === 403) {
      throw new ForbiddenException('The assignee must be an active member of this project');
    }
    if (membershipRequest === 'assignee' && status === 404) {
      throw new ServiceUnavailableException('Workspace assignee lookup is unavailable');
    }
    if (status === 403 || (status === 404 && membershipRequest)) {
      throw new ForbiddenException('You are not a member of this project');
    }
    if (status === 404) {
      throw new ServiceUnavailableException(
        'Workspace evidence policy endpoint is not available',
      );
    }
    if (status === 504) throw new GatewayTimeoutException('Workspace timed out');
    throw toInfrastructureException(error, 'Workspace service');
  }
}
