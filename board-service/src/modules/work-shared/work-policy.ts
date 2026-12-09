import { ProjectAccessContext, ProjectRole } from '../../common/access/project-access.types';

export const WORK_ROLES = {
  contributors: [ProjectRole.OWNER, ProjectRole.MEMBER],
  managers: [ProjectRole.OWNER],
} as const;

export function isManager(access: Pick<ProjectAccessContext, 'role'>): boolean {
  return (WORK_ROLES.managers as readonly ProjectRole[]).includes(access.role);
}

export function isContributor(access: Pick<ProjectAccessContext, 'role'>): boolean {
  return (WORK_ROLES.contributors as readonly ProjectRole[]).includes(access.role);
}

export const TASK_UPDATE_PERMISSION = 'task.update';

export function canUpdateTasks(access: Pick<ProjectAccessContext, 'role' | 'permissions'>): boolean {
  if (access.role === ProjectRole.OWNER) return true;
  if (access.permissions?.length) return access.permissions.includes(TASK_UPDATE_PERMISSION);
  return isContributor(access);
}
