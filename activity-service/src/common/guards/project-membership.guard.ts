import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';
import { WorkspaceClient } from '../clients/workspace.client';
import { AccessRequest } from '../access/project-access.types';
import { AuthenticatedUserGuard } from './authenticated-user.guard';

@Injectable()
export class ProjectMembershipGuard implements CanActivate {
  constructor(
    private readonly authenticatedUserGuard: AuthenticatedUserGuard,
    private readonly workspaceClient: WorkspaceClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    this.authenticatedUserGuard.canActivate(context);
    const request = context.switchToHttp().getRequest<Request & AccessRequest>();
    const projectId = request.params.projectId;
    const user = request.currentUser;
    if (!projectId || !user) {
      throw new ForbiddenException('Project ID is required');
    }

    const role = await this.workspaceClient.getProjectRole(
      projectId,
      user.userId,
      user.authorization,
      true,
    );
    request.projectAccess = { ...user, role };
    return true;
  }
}
