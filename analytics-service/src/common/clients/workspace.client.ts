import { HttpService } from '@nestjs/axios';
import {
  ForbiddenException,
  GatewayTimeoutException,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isAxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';
import { ProjectRole } from '../auth/auth.types';
import { withRetry } from '../http/resilient-request';

interface MembershipResponse {
  userId?: unknown;
  role?: unknown;
  permissions?: unknown;
}

type WorkspaceResponse = MembershipResponse & { data?: MembershipResponse };

@Injectable()
export class WorkspaceClient {
  private readonly baseUrl: string;

  constructor(
    private readonly httpService: HttpService,
    @Optional() configService?: ConfigService,
  ) {
    const rawUrl =
      configService?.get<string>('WORKSPACE_SERVICE_URL') ||
      process.env.WORKSPACE_SERVICE_URL ||
      'http://localhost:3001';
    this.baseUrl = rawUrl.replace(/\/+$/, '');
  }

  async requireProjectMembership(
    projectId: string,
    userId: string,
    authorization: string,
  ): Promise<ProjectRole> {
    const result = await this.getProjectMembership(
      projectId,
      userId,
      authorization,
    );
    return result.role;
  }

  async getProjectMembership(
    projectId: string,
    userId: string,
    authorization: string,
  ): Promise<{ role: ProjectRole; permissions: string[] }> {
    const url = `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/members/me?requireExistingProject=true`;
    let body: WorkspaceResponse | null;
    try {
      const response = await withRetry(() =>
        firstValueFrom(
          this.httpService.get<WorkspaceResponse>(url, {
            headers: { authorization },
          }),
        ),
      );
      body = response.data;
    } catch (error) {
      if (isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 401) {
          throw new UnauthorizedException('Workspace rejected the access token');
        }
        if (status === 403 || status === 404) {
          throw new ForbiddenException('You are not a member of this project');
        }
        if (
          status === 504 ||
          error.code === 'ECONNABORTED' ||
          error.code === 'ETIMEDOUT'
        ) {
          throw new GatewayTimeoutException('Workspace service timed out');
        }
      }
      throw new ServiceUnavailableException('Workspace service is unavailable');
    }

    const membership = body?.data ?? body;
    if (typeof membership?.userId !== 'string' || !membership.userId) {
      throw new ServiceUnavailableException(
        'Workspace returned an invalid membership',
      );
    }
    if (membership.userId !== userId) {
      throw new UnauthorizedException(
        'Gateway user ID does not match the authenticated user',
      );
    }

    const role =
      typeof membership.role === 'string' ? membership.role.toUpperCase() : '';
    if (role !== 'OWNER' && role !== 'MEMBER' && role !== 'VIEWER') {
      throw new ServiceUnavailableException(
        'Workspace returned an invalid membership role',
      );
    }
    const permissions = Array.isArray(membership.permissions)
      ? membership.permissions.filter((p): p is string => typeof p === 'string')
      : [];
    return { role, permissions };
  }

  async getProjectMemberNames(projectId: string, authorization: string): Promise<Record<string, string>> {
    const url = `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/members`;
    try {
      const response = await firstValueFrom(
        this.httpService.get<unknown>(url, { headers: { authorization } }),
      );
      const body = response.data as { data?: unknown; members?: unknown } | null;
      const payload = (body && typeof body === 'object' && 'data' in body ? body.data : body) as
        | { members?: unknown }
        | null;
      const members = Array.isArray(payload?.members) ? payload.members : [];
      const names: Record<string, string> = {};
      for (const member of members) {
        if (!member || typeof member !== 'object') continue;
        const { userId, displayName, email } = member as Record<string, unknown>;
        if (typeof userId !== 'string' || !userId) continue;
        const name =
          typeof displayName === 'string' && displayName.trim()
            ? displayName.trim()
            : typeof email === 'string' && email.trim()
              ? email.trim()
              : '';
        if (name) names[userId] = name.slice(0, 120);
      }
      return names;
    } catch {
      return {};
    }
  }

  async getProjectName(projectId: string, authorization: string): Promise<string | undefined> {
    const url = `${this.baseUrl}/projects/${encodeURIComponent(projectId)}`;
    try {
      const response = await firstValueFrom(
        this.httpService.get<unknown>(url, { headers: { authorization } }),
      );
      const body = response.data as { data?: { name?: unknown }; name?: unknown } | null;
      const name = body?.data?.name ?? body?.name;
      return typeof name === 'string' && name.trim() ? name.trim().slice(0, 200) : undefined;
    } catch {
      return undefined;
    }
  }
}
