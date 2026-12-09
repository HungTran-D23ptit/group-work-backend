export enum ProjectRole {
  OWNER = 'OWNER',
  MEMBER = 'MEMBER',
  VIEWER = 'VIEWER',
}

export interface AuthenticatedUser {
  userId: string;
  authorization: string;
}

export interface ProjectAccessContext extends AuthenticatedUser {
  role: ProjectRole;
}

export interface AccessRequest {
  currentUser?: AuthenticatedUser;
  projectAccess?: ProjectAccessContext;
}

export function isProjectRole(value: unknown): value is ProjectRole {
  return (
    value === ProjectRole.OWNER ||
    value === ProjectRole.MEMBER ||
    value === ProjectRole.VIEWER
  );
}
