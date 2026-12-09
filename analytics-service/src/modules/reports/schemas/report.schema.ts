import { randomUUID } from 'node:crypto';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import {
  DATE_BASES,
  DateBasis,
  PersonalReportInsights,
  ProjectReportInsights,
  REPORT_TIMEZONE,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TaskPriority,
  TaskStatus,
} from '../../analysis/analysis.calculator';

export const REPORT_TYPES = ['PROJECT', 'PERSONAL'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_STATUSES = ['DRAFT', 'FINALIZED', 'PUBLISHED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_AI_STATUSES = ['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED'] as const;
export type ReportAiStatus = (typeof REPORT_AI_STATUSES)[number];

export const REPORT_DATA_SOURCES = ['DEVELOPMENT_FIXTURE', 'BOARD'] as const;
export type ReportDataSource = (typeof REPORT_DATA_SOURCES)[number];

export const REPORT_SNAPSHOT_SCOPES = ['ALL', 'DATE_RANGE'] as const;
export type ReportSnapshotScope = (typeof REPORT_SNAPSHOT_SCOPES)[number];

export const REPORT_AUDIT_ACTIONS = [
  'UPDATE_DRAFT',
  'REFRESH_SNAPSHOT',
  'CREATE_VERSION',
  'FINALIZE',
  'PUBLISH',
  'MEMBER_COMMENT',
  'SHARE',
] as const;
export type ReportAuditAction = (typeof REPORT_AUDIT_ACTIONS)[number];

export const REFERENCED_REPORT_DELETE_CONFLICT_MESSAGE =
  'Bản này là nguồn của phiên bản khác nên không thể xóa.';

@Schema({ _id: false })
export class CurrentSubmissionSnapshot {
  @Prop({ required: true })
  submittedAt!: string;

  @Prop()
  dueAt?: string;
}

export const CurrentSubmissionSnapshotSchema = SchemaFactory.createForClass(
  CurrentSubmissionSnapshot,
);

@Schema({ _id: false })
export class ApprovedSubmissionSnapshot {
  @Prop({ required: true })
  submittedAt!: string;

  @Prop({ required: true })
  dueAt!: string;

  @Prop()
  approvedAt?: string;
}

export const ApprovedSubmissionSnapshotSchema = SchemaFactory.createForClass(
  ApprovedSubmissionSnapshot,
);

@Schema({ _id: false })
export class SnapshotTaskTrace {
  @Prop({ required: true, min: 0 })
  evidenceCount!: number;

  @Prop({ required: true, min: 0 })
  approvedEvidenceCount!: number;
}

export const SnapshotTaskTraceSchema = SchemaFactory.createForClass(SnapshotTaskTrace);

@Schema({ _id: false })
export class SnapshotTask {
  @Prop({ required: true })
  id!: string;

  @Prop({ maxlength: 300 })
  title?: string;

  @Prop({ type: String, enum: TASK_PRIORITIES })
  priority?: TaskPriority;

  @Prop({ type: [String], default: undefined })
  requirements?: string[];

  @Prop({ maxlength: 1000 })
  note?: string;

  @Prop({ type: [{ _id: false, title: { type: String, maxlength: 300 }, done: Boolean }], default: undefined })
  checklist?: { title: string; done: boolean }[];

  @Prop({ required: true })
  assigneeId!: string;

  @Prop({ type: String, required: true, enum: TASK_STATUSES })
  status!: TaskStatus;

  @Prop({ required: true })
  dueAt!: string;

  @Prop()
  createdAt?: string;

  @Prop()
  cancelled?: boolean;

  @Prop({ type: CurrentSubmissionSnapshotSchema })
  currentSubmission?: CurrentSubmissionSnapshot;

  @Prop({ type: ApprovedSubmissionSnapshotSchema })
  approvedSubmission?: ApprovedSubmissionSnapshot;

  @Prop({ type: SnapshotTaskTraceSchema })
  trace?: SnapshotTaskTrace;
}

export const SnapshotTaskSchema = SchemaFactory.createForClass(SnapshotTask);

@Schema({ _id: false })
export class SnapshotByStatus {
  @Prop({ required: true, min: 0 })
  BACKLOG!: number;

  @Prop({ required: true, min: 0 })
  TODO!: number;

  @Prop({ required: true, min: 0 })
  IN_PROGRESS!: number;

  @Prop({ required: true, min: 0 })
  IN_REVIEW!: number;

  @Prop({ required: true, min: 0 })
  DONE!: number;
}

export const SnapshotByStatusSchema = SchemaFactory.createForClass(SnapshotByStatus);

@Schema({ _id: false })
export class SnapshotOverview {
  @Prop({ required: true, min: 0 })
  total!: number;

  @Prop({ required: true, min: 0 })
  done!: number;

  @Prop({ required: true, min: 0, max: 100 })
  completionRate!: number;

  @Prop({ required: true, min: 0 })
  inProgress!: number;

  @Prop({ required: true, min: 0 })
  overdueUnsubmitted!: number;

  @Prop({ type: SnapshotByStatusSchema, required: true })
  byStatus!: SnapshotByStatus;

  @Prop({ required: true, min: 0 })
  scoredTaskCount!: number;

  @Prop({ required: true, min: 0 })
  missingApprovedSubmissionCount!: number;

  @Prop({ type: Number, default: null, min: 0, max: 10 })
  approvedTaskAverage!: number | null;

  @Prop({ required: true })
  computedAt!: string;
}

export const SnapshotOverviewSchema = SchemaFactory.createForClass(SnapshotOverview);

@Schema({ _id: false })
export class SnapshotDateRange {
  @Prop({ required: true })
  fromDate!: string;

  @Prop({ required: true })
  toDate!: string;

  @Prop({ type: String, required: true, enum: DATE_BASES })
  dateBasis!: DateBasis;

  @Prop({ type: String, required: true, enum: [REPORT_TIMEZONE], default: REPORT_TIMEZONE })
  timezone!: typeof REPORT_TIMEZONE;

  @Prop({ maxlength: 120 })
  periodLabel?: string;
}

export const SnapshotDateRangeSchema = SchemaFactory.createForClass(SnapshotDateRange);

@Schema({ _id: false })
export class SnapshotDataQuality {
  @Prop({ required: true, min: 0 })
  missingCreatedAtCount!: number;

  @Prop({ required: true, min: 0 })
  missingCurrentSubmissionCount!: number;

  @Prop({ required: true, min: 0 })
  missingApprovedSubmissionCount!: number;

  @Prop({ required: true, min: 0 })
  missingApprovedAtCount!: number;

  @Prop({ required: true, min: 0 })
  excludedByMissingBasisCount!: number;

  @Prop({ type: [String], default: [] })
  excludedByMissingBasisTaskIds!: string[];

  @Prop({ min: 0 })
  sourceExcludedCount?: number;

  @Prop({ type: [{ _id: false, taskId: { type: String, required: true }, reason: { type: String, required: true } }], default: undefined })
  sourceExcludedTasks?: { taskId: string; reason: string }[];

  @Prop({ type: Boolean })
  dueHistoryUnavailable?: boolean;

  @Prop({ type: Boolean })
  traceUnavailable?: boolean;
}

export const SnapshotDataQualitySchema = SchemaFactory.createForClass(SnapshotDataQuality);

@Schema({ _id: false })
export class ReportSnapshot {
  @Prop({ type: String, required: true, enum: REPORT_SNAPSHOT_SCOPES, default: 'ALL' })
  scope!: ReportSnapshotScope;

  @Prop({ type: SnapshotDateRangeSchema })
  dateRange?: SnapshotDateRange;

  @Prop({ type: String, required: true, enum: REPORT_DATA_SOURCES })
  dataSource!: ReportDataSource;

  @Prop({ type: [SnapshotTaskSchema], required: true })
  tasks!: SnapshotTask[];

  @Prop({ type: SnapshotOverviewSchema, required: true })
  overview!: SnapshotOverview;

  @Prop({ type: SnapshotDataQualitySchema })
  dataQuality?: SnapshotDataQuality;

  @Prop({ type: MongooseSchema.Types.Mixed })
  projectInsights?: ProjectReportInsights;

  @Prop({ type: MongooseSchema.Types.Mixed })
  personalInsights?: PersonalReportInsights;

  @Prop({ type: MongooseSchema.Types.Mixed })
  memberNames?: Record<string, string>;

  @Prop({ maxlength: 200 })
  projectName?: string;
}

export const ReportSnapshotSchema = SchemaFactory.createForClass(ReportSnapshot);

@Schema({ _id: false })
export class ReportAuditChanges {
  @Prop()
  title?: string;

  @Prop()
  ownerComment?: string;

  @Prop()
  previousTaskCount?: number;

  @Prop()
  newTaskCount?: number;

  @Prop()
  invalidatedAiStatus?: string;

  @Prop()
  previousReportId?: string;

  @Prop()
  version?: number;

  @Prop()
  memberId?: string;

  @Prop()
  memberComment?: string;

  @Prop({ type: String, enum: REPORT_STATUSES })
  fromStatus?: ReportStatus;

  @Prop({ type: String, enum: REPORT_STATUSES })
  toStatus?: ReportStatus;

  @Prop({ type: [String], default: undefined })
  viewerIds?: string[];
}

export const ReportAuditChangesSchema = SchemaFactory.createForClass(ReportAuditChanges);

@Schema({ _id: false })
export class ReportAuditEvent {
  @Prop({ type: String, required: true, enum: REPORT_AUDIT_ACTIONS })
  action!: ReportAuditAction;

  @Prop({ required: true })
  actorId!: string;

  @Prop({ required: true })
  at!: Date;

  @Prop({ required: true, min: 1 })
  revision!: number;

  @Prop({ type: ReportAuditChangesSchema, required: true })
  changes!: ReportAuditChanges;
}

export const ReportAuditEventSchema = SchemaFactory.createForClass(ReportAuditEvent);

@Schema({ _id: false })
export class ReportMemberComment {
  @Prop({ required: true })
  memberId!: string;

  @Prop({ required: true, maxlength: 4000 })
  content!: string;

  @Prop({ required: true })
  updatedBy!: string;

  @Prop({ required: true })
  updatedAt!: Date;
}

export const ReportMemberCommentSchema = SchemaFactory.createForClass(ReportMemberComment);

@Schema({ timestamps: true, collection: 'reports', autoIndex: false })
export class Report {
  @Prop({ required: true, index: true })
  projectId!: string;

  @Prop({ required: true, index: true, default: () => randomUUID() })
  seriesId!: string;

  @Prop({ required: true, default: 1, min: 1 })
  version!: number;

  @Prop({ type: String, default: null })
  previousReportId!: string | null;

  @Prop({ type: String, required: true, enum: REPORT_TYPES })
  type!: ReportType;

  @Prop()
  subjectUserId?: string;

  @Prop({ required: true })
  title!: string;

  @Prop({ type: String, required: true, enum: REPORT_STATUSES, default: 'DRAFT' })
  status!: ReportStatus;

  @Prop({ required: true })
  createdBy!: string;

  @Prop({ type: ReportSnapshotSchema, required: true })
  snapshot!: ReportSnapshot;

  @Prop({ type: [ReportAuditEventSchema], default: [] })
  auditEvents!: ReportAuditEvent[];

  @Prop({ default: 1, min: 1 })
  revision!: number;

  @Prop({ default: '' })
  ownerComment!: string;

  @Prop({ type: String, default: 'PENDING', enum: REPORT_AI_STATUSES })
  aiStatus!: ReportAiStatus;

  @Prop({ type: Date, default: null })
  lastRefreshedAt!: Date | null;

  @Prop({ type: [String], default: [] })
  viewerGrants!: string[];

  @Prop({ type: [ReportMemberCommentSchema], default: [] })
  memberComments!: ReportMemberComment[];

  @Prop({ type: Date, default: null })
  finalizedAt!: Date | null;

  @Prop({ type: String, default: null })
  finalizedBy!: string | null;

  @Prop({ type: Date, default: null })
  publishedAt!: Date | null;

  @Prop({ type: String, default: null })
  publishedBy!: string | null;
}

export type ReportDocument = HydratedDocument<Report>;
export const ReportSchema = SchemaFactory.createForClass(Report);
ReportSchema.path('snapshot').validate(function (snapshot?: ReportSnapshot) {
  if (!snapshot) return false;
  if (snapshot.scope === 'DATE_RANGE') return Boolean(snapshot.dateRange);
  if (snapshot.scope === 'ALL') return !snapshot.dateRange;
  return true;
}, 'Snapshot dateRange metadata must match snapshot scope');
ReportSchema.index({ projectId: 1, status: 1, createdAt: -1 });
ReportSchema.index({ projectId: 1, previousReportId: 1 });
ReportSchema.index({ projectId: 1, seriesId: 1, version: 1 }, { unique: true });
