import { ForbiddenException, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/auth.types';
import { WorkspaceClient } from '../clients/workspace.client';

export const ANALYTICS_PERMISSIONS = [
  'analytics.view',
  'report.create',
  'report.read.all',
  'report.read.own',
  'report.read.shared',
  'report.read.project',
  'report.read.member',
  'report.read.draft',
  'report.update',
  'report.delete',
  'report.finalize',
  'report.publish',
  'report.export',
  'report.share',
] as const;

export type AnalyticsPermission = (typeof ANALYTICS_PERMISSIONS)[number];

export interface PermissionContext {
  permissions: readonly AnalyticsPermission[];
  mode: 'integrated';
}

export const WORKSPACE_PERMISSION = {
  REPORT_MANAGE: 'report.manage',
  REPORT_READ: 'report.read',
  REPORT_READ_MEMBER: 'report.read.member',
  ANALYTICS_READ: 'analytics.read',
} as const;

const MANAGE_GRANTS: readonly AnalyticsPermission[] = [
  'report.create',
  'report.read.all',
  'report.read.own',
  'report.read.shared',
  'report.read.project',
  'report.read.member',
  'report.read.draft',
  'report.update',
  'report.delete',
  'report.finalize',
  'report.publish',
  'report.export',
  'report.share',
];
const READ_GRANTS: readonly AnalyticsPermission[] = [
  'report.read.project',
  'report.read.own',
  'report.read.shared',
  'report.export',
];
const READ_MEMBER_GRANTS: readonly AnalyticsPermission[] = ['report.read.member', 'report.export'];

export function mapWorkspacePermissions(
  role: string,
  workspacePermissions: readonly string[],
): AnalyticsPermission[] {
  const granted = new Set<AnalyticsPermission>();
  const has = (code: string) => workspacePermissions.includes(code);
  if (role === 'OWNER' || has(WORKSPACE_PERMISSION.REPORT_MANAGE)) MANAGE_GRANTS.forEach((p) => granted.add(p));
  if (has(WORKSPACE_PERMISSION.REPORT_READ)) READ_GRANTS.forEach((p) => granted.add(p));
  if (has(WORKSPACE_PERMISSION.REPORT_READ_MEMBER)) READ_MEMBER_GRANTS.forEach((p) => granted.add(p));
  if (role === 'OWNER' || has(WORKSPACE_PERMISSION.ANALYTICS_READ)) granted.add('analytics.view');
  return ANALYTICS_PERMISSIONS.filter((p) => granted.has(p));
}

const CACHE_TTL_MS = 3000;

@Injectable()
export class AnalyticsPermissionsService {
  private readonly cache = new Map<string, { at: number; value: Promise<PermissionContext> }>();

  constructor(@Optional() private readonly workspace?: WorkspaceClient) {}

  async resolve(user: AuthenticatedUser, projectId: string): Promise<PermissionContext> {
    if (!user?.id) throw new ForbiddenException('Authenticated identity required');
    if (!user.authorization) throw new UnauthorizedException('A Bearer access token is required');
    if (!this.workspace) throw new ForbiddenException('Project membership cannot be verified');

    const key = `${user.id}\u0000${projectId}\u0000${user.authorization}`;
    const now = Date.now();
    const hit = this.cache.get(key);
    if (hit && now - hit.at < CACHE_TTL_MS) return hit.value;
    for (const [k, v] of this.cache) if (now - v.at >= CACHE_TTL_MS) this.cache.delete(k);

    const value = this.workspace
      .getProjectMembership(projectId, user.id, user.authorization)
      .then(({ role, permissions }) => ({
        permissions: mapWorkspacePermissions(role, permissions),
        mode: 'integrated' as const,
      }));
    this.cache.set(key, { at: now, value });
    value.catch(() => this.cache.delete(key));
    return value;
  }

  async require(user: AuthenticatedUser, projectId: string, permission: AnalyticsPermission) {
    const context = await this.resolve(user, projectId);
    if (!context.permissions.includes(permission)) {
      throw new ForbiddenException('Required permission: ' + permission);
    }
    return context;
  }
}

export function canReadReport(
  context: PermissionContext,
  userId: string,
  report: { type: string; status: string; subjectUserId?: string; viewerGrants?: string[] },
) {
  const p = context.permissions;
  if (report.status !== 'PUBLISHED' && !p.includes('report.read.draft')) return false;
  return (
    p.includes('report.read.all') ||
    (report.type === 'PROJECT' && p.includes('report.read.project')) ||
    (report.type === 'PERSONAL' &&
      (p.includes('report.read.member') ||
        (p.includes('report.read.own') && report.subjectUserId === userId) ||
        (p.includes('report.read.shared') && report.viewerGrants?.includes(userId))))
  );
}
