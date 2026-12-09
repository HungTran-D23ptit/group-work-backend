import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { isProjectRole, ProjectRole } from '../access/project-access.types';
import {
  isAxiosError,
  toInfrastructureException,
  withRetry,
} from '../http/resilient-request';

interface MembershipResponse {
  userId?: unknown;
  role?: unknown;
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

  async getProjectRole(
    projectId: string,
    userId: string,
    authorization: string,
    requireExistingProject = false,
  ): Promise<ProjectRole> {
    const query = requireExistingProject ? '?requireExistingProject=true' : '';
    const url = `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/members/me${query}`;
    let body: MembershipResponse | ResponseEnvelope<MembershipResponse>;
    try {
      const response = await withRetry(() =>
        firstValueFrom(
          this.httpService.get<
            MembershipResponse | ResponseEnvelope<MembershipResponse>
          >(url, { headers: { Authorization: authorization }, timeout: 3000 }),
        ),
      );
      body = response.data;
    } catch (error: unknown) {
      this.throwWorkspaceError(error);
    }

    const membership: MembershipResponse =
      'data' in body && body.data !== undefined
        ? body.data
        : (body as MembershipResponse);
    if (membership.userId !== userId) {
      throw new UnauthorizedException(
        'Gateway user ID does not match the authenticated Workspace user',
      );
    }
    const role =
      typeof membership.role === 'string'
        ? membership.role.toUpperCase()
        : membership.role;
    if (!isProjectRole(role)) {
      throw new ServiceUnavailableException(
        'Workspace returned an invalid project membership role',
      );
    }
    return role;
  }

  private throwWorkspaceError(error: unknown): never {
    if (!isAxiosError(error)) {
      throw new ServiceUnavailableException(
        'Unable to communicate with Workspace service',
      );
    }
    const status = error.response?.status;
    if (status === 401) {
      throw new UnauthorizedException('Workspace rejected the access token');
    }
    if (status === 403 || status === 404) {
      throw new ForbiddenException('You are no longer a member of this project');
    }
    throw toInfrastructureException(error, 'Workspace service');
  }
}
