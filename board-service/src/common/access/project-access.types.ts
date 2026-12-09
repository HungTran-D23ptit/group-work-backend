export enum ProjectRole {
  OWNER = 'OWNER',
  MEMBER = 'MEMBER',
  VIEWER = 'VIEWER',
}

export interface ProjectAccessContext {
  userId: string;
  userName: string | null;
  role: ProjectRole;
  roleName?: string;
  permissions?: string[];
  authorization: string;
}

export interface ProjectAccessRequest {
  projectAccess?: ProjectAccessContext;
}

export function isProjectRole(value: unknown): value is ProjectRole {
  return (
    value === ProjectRole.OWNER ||
    value === ProjectRole.MEMBER ||
    value === ProjectRole.VIEWER
  );
}

export function canWrite(role: ProjectRole): boolean {
  return role === ProjectRole.OWNER || role === ProjectRole.MEMBER;
}
