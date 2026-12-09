import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DATE_BASES, DateBasis, REPORT_TIMEZONE } from '../../analysis/analysis.calculator';
import {
  REPORT_AI_STATUSES,
  REPORT_DATA_SOURCES,
  REPORT_SNAPSHOT_SCOPES,
  REPORT_STATUSES,
  REPORT_TYPES,
  ReportAiStatus,
  ReportDataSource,
  ReportSnapshotScope,
  ReportStatus,
  ReportType,
} from '../schemas/report.schema';

export class SnapshotDateRangeResponseDto {
  @ApiProperty({ example: '2026-11-24' })
  fromDate!: string;

  @ApiProperty({ example: '2026-11-27' })
  toDate!: string;

  @ApiProperty({ type: String, enum: DATE_BASES, example: 'SUBMITTED_AT' })
  dateBasis!: DateBasis;

  @ApiProperty({ type: String, example: REPORT_TIMEZONE })
  timezone!: typeof REPORT_TIMEZONE;

  @ApiPropertyOptional({ example: 'Đợt 1 - Giữa kỳ' })
  periodLabel?: string;
}

export class SnapshotDataQualityResponseDto {
  @ApiProperty({ example: 0 })
  missingCreatedAtCount!: number;

  @ApiProperty({ example: 0 })
  missingCurrentSubmissionCount!: number;

  @ApiProperty({ example: 0 })
  missingApprovedSubmissionCount!: number;

  @ApiProperty({ example: 0 })
  missingApprovedAtCount!: number;

  @ApiProperty({ example: 0 })
  excludedByMissingBasisCount!: number;

  @ApiProperty({ type: [String], example: [] })
  excludedByMissingBasisTaskIds!: string[];

  @ApiPropertyOptional({ example: 1, description: 'Board: số task bị loại khi chuyển đổi nguồn' })
  sourceExcludedCount?: number;

  @ApiPropertyOptional({ example: [{ taskId: 't-9', reason: 'MULTIPLE_ASSIGNEES' }], description: 'MULTIPLE_ASSIGNEES | UNASSIGNED | MISSING_DUE_DATE | UNSUPPORTED_STATUS | INVALID_RECORD' })
  sourceExcludedTasks?: { taskId: string; reason: string }[];

  @ApiPropertyOptional({ example: true, description: 'Board chưa lưu lịch sử hạn theo lần nộp; hạn áp dụng = hạn hiện tại' })
  dueHistoryUnavailable?: boolean;
}

export class SnapshotOverviewResponseDto {
  @ApiProperty({ example: 4 })
  total!: number;

  @ApiProperty({ example: 2 })
  done!: number;

  @ApiProperty({ example: 50 })
  completionRate!: number;

  @ApiProperty({ example: 2 })
  inProgress!: number;

  @ApiProperty({ example: 0 })
  overdueUnsubmitted!: number;

  @ApiProperty({
    example: { BACKLOG: 0, TODO: 0, IN_PROGRESS: 1, IN_REVIEW: 1, DONE: 2 },
  })
  byStatus!: Record<string, number>;

  @ApiProperty({ example: 2 })
  scoredTaskCount!: number;

  @ApiProperty({ example: 0 })
  missingApprovedSubmissionCount!: number;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 9 })
  approvedTaskAverage!: number | null;

  @ApiProperty({ example: '2026-11-29T00:00:00.000Z' })
  computedAt!: string;
}

export class ReportSnapshotResponseDto {
  @ApiProperty({ type: String, enum: REPORT_SNAPSHOT_SCOPES, example: 'ALL' })
  scope!: ReportSnapshotScope;

  @ApiPropertyOptional({ type: () => SnapshotDateRangeResponseDto })
  dateRange?: SnapshotDateRangeResponseDto;

  @ApiProperty({ type: String, enum: REPORT_DATA_SOURCES, example: 'BOARD' })
  dataSource!: ReportDataSource;

  @ApiProperty({ type: [Object] })
  tasks!: Record<string, unknown>[];

  @ApiProperty({ type: () => SnapshotOverviewResponseDto })
  overview!: SnapshotOverviewResponseDto;

  @ApiPropertyOptional({ type: () => SnapshotDataQualityResponseDto })
  dataQuality?: SnapshotDataQualityResponseDto;
}

export class ReportListItemResponseDto {
  @ApiProperty({ example: '6748e1a2b3c4d5e6f7a8b9c0' })
  _id!: string;

  @ApiProperty({ example: 'a7b2c3d4-e5f6-4789-8012-3456789abcde' })
  seriesId!: string;

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiPropertyOptional({ type: String, nullable: true, example: null })
  previousReportId!: string | null;

  @ApiProperty({ example: 'Sprint 1 Report' })
  title!: string;

  @ApiProperty({ type: String, enum: REPORT_TYPES, example: 'PROJECT' })
  type!: ReportType;

  @ApiProperty({ type: String, enum: REPORT_STATUSES, example: 'DRAFT' })
  status!: ReportStatus;

  @ApiPropertyOptional({ example: 'user-1' })
  subjectUserId?: string;

  @ApiProperty({ example: '2026-11-29T00:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-11-29T00:00:00.000Z' })
  updatedAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true, example: null })
  lastRefreshedAt!: Date | null;

  @ApiProperty({ example: 1 })
  revision!: number;

  @ApiProperty({ type: String, enum: REPORT_AI_STATUSES, example: 'PENDING' })
  aiStatus!: ReportAiStatus;
}

export class ReportListResponseDto {
  @ApiProperty({ type: () => [ReportListItemResponseDto] })
  items!: ReportListItemResponseDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 1 })
  total!: number;
}

export class ReportVersionHistoryResponseDto {
  @ApiProperty({ example: 'a7b2c3d4-e5f6-4789-8012-3456789abcde' })
  seriesId!: string;

  @ApiProperty({ example: 2 })
  latestVersion!: number;

  @ApiProperty({ type: () => [ReportListItemResponseDto] })
  items!: ReportListItemResponseDto[];
}

export class ReportDetailResponseDto extends ReportListItemResponseDto {
  @ApiProperty({ example: 'project-id' })
  projectId!: string;

  @ApiProperty({ example: 'user-1' })
  createdBy!: string;

  @ApiProperty({ type: () => ReportSnapshotResponseDto })
  snapshot!: ReportSnapshotResponseDto;

  @ApiProperty({ type: [Object] })
  auditEvents!: Record<string, unknown>[];

  @ApiProperty({ example: '' })
  ownerComment!: string;

  @ApiProperty({ type: [String], example: [] })
  viewerGrants!: string[];

  @ApiProperty({ type: [Object], example: [], description: 'Mục 64: nhận xét Owner theo từng thành viên (chỉ báo cáo dự án)' })
  memberComments!: Record<string, unknown>[];

  @ApiProperty({ nullable: true, example: null, description: 'Mục 65: thời điểm chốt' })
  finalizedAt!: string | null;

  @ApiProperty({ nullable: true, example: null, description: 'Mục 67: thời điểm công bố' })
  publishedAt!: string | null;
}

export class ReportUpdateResultDto {
  @ApiProperty({ example: '6748e1a2b3c4d5e6f7a8b9c0' })
  id!: string;

  @ApiProperty({ example: 2 })
  revision!: number;
}

export class ReportDeleteResultDto {
  @ApiProperty({ example: true })
  deleted!: boolean;
}
