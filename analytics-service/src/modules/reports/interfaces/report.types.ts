import {
  AnalysisTask,
  DateRangeMetadata,
  OverviewMetrics,
  PersonalReportInsights,
  ProjectReportInsights,
  ProjectReportSummaryMetrics,
  SnapshotDataQuality,
} from '../../analysis/analysis.calculator';
import {
  ReportAiStatus,
  ReportAuditAction,
  ReportDataSource,
  ReportSnapshotScope,
  ReportStatus,
  ReportType,
} from '../schemas/report.schema';

export interface ReportSnapshotRecord {
  scope: ReportSnapshotScope;
  dateRange?: DateRangeMetadata;
  dataSource: ReportDataSource;
  tasks: AnalysisTask[];
  overview: OverviewMetrics;
  dataQuality?: SnapshotDataQuality;
  projectInsights?: ProjectReportInsights;
  personalInsights?: PersonalReportInsights;
  memberNames?: Record<string, string>;
  projectName?: string;
}

export interface ReportAuditChangesRecord {
  title?: string;
  ownerComment?: string;
  previousTaskCount?: number;
  newTaskCount?: number;
  invalidatedAiStatus?: string;
  previousReportId?: string;
  version?: number;
  memberId?: string;
  memberComment?: string;
  fromStatus?: ReportStatus;
  toStatus?: ReportStatus;
  viewerIds?: string[];
}

export interface ReportMemberCommentRecord {
  memberId: string;
  content: string;
  updatedBy: string;
  updatedAt: Date;
}

export interface ReportAuditEventRecord {
  action: ReportAuditAction;
  actorId: string;
  at: Date;
  revision: number;
  changes: ReportAuditChangesRecord;
}

export interface ReportRecord {
  _id: unknown;
  projectId: string;
  seriesId: string;
  version: number;
  previousReportId: string | null;
  type: ReportType;
  subjectUserId?: string;
  title: string;
  status: ReportStatus;
  createdBy: string;
  snapshot: ReportSnapshotRecord;
  auditEvents: ReportAuditEventRecord[];
  revision: number;
  ownerComment: string;
  aiStatus: ReportAiStatus;
  lastRefreshedAt: Date | null;
  viewerGrants: string[];
  memberComments?: ReportMemberCommentRecord[];
  finalizedAt?: Date | null;
  finalizedBy?: string | null;
  publishedAt?: Date | null;
  publishedBy?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CreateReportInput {
  projectId: string;
  seriesId: string;
  version: number;
  previousReportId: string | null;
  type: ReportType;
  subjectUserId?: string;
  title: string;
  createdBy: string;
  snapshot: ReportSnapshotRecord;
  auditEvents?: ReportAuditEventRecord[];
}

export interface ReportListItem {
  _id: unknown;
  seriesId: string;
  version: number;
  previousReportId: string | null;
  title: string;
  type: ReportType;
  status: ReportStatus;
  subjectUserId?: string;
  snapshot?: {
    scope: ReportSnapshotScope;
    dateRange?: DateRangeMetadata;
  };
  createdAt?: Date;
  updatedAt?: Date;
  lastRefreshedAt?: Date | null;
  revision: number;
  aiStatus: ReportAiStatus;
}

export interface ReportListResult {
  items: ReportListItem[];
  page: number;
  limit: number;
  total: number;
}

export interface ReportVersionItem {
  _id: unknown;
  seriesId: string;
  version: number;
  previousReportId: string | null;
  title: string;
  type: ReportType;
  status: ReportStatus;
  subjectUserId?: string;
  snapshot?: {
    scope: ReportSnapshotScope;
    dateRange?: DateRangeMetadata;
  };
  revision: number;
  aiStatus: ReportAiStatus;
  lastRefreshedAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ReportVersionHistoryResult {
  seriesId: string;
  latestVersion: number;
  items: ReportVersionItem[];
}

export interface PublicProjectReportSummary {
  _id: unknown;
  seriesId: string;
  version: number;
  title: string;
  type: ReportType;
  status: ReportStatus;
  scope: ReportSnapshotScope;
  dateRange?: DateRangeMetadata;
  overview: OverviewMetrics;
  projectSummary?: ProjectReportSummaryMetrics;
  publishedAt?: Date | null;
  myMemberComment?: { content: string; updatedAt: Date };
}

export interface ReportStatusTransitionResult {
  id: unknown;
  status: ReportStatus;
  revision: number;
  finalizedAt?: Date | null;
  publishedAt?: Date | null;
}

export interface ReportShareResult {
  id: unknown;
  revision: number;
  viewerGrants: string[];
}

export interface MemberCommentResult {
  id: unknown;
  revision: number;
  memberComments: ReportMemberCommentRecord[];
}

export interface UpdateDraftResult {
  id: unknown;
  revision: number;
}

export interface DeleteDraftResult {
  deleted: boolean;
}
