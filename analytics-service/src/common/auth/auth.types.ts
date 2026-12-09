import { Request } from 'express';

export interface AuthenticatedUser {
  readonly id: string;
  readonly authorization?: string;
}

export type ProjectRole = 'OWNER' | 'MEMBER' | 'VIEWER';

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  projectRole?: ProjectRole;
  projectPermissions?: string[];
}
