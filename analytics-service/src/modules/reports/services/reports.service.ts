import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  StreamableFile,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import {
  AnalyticsPermissionsService,
  PermissionContext,
  canReadReport,
} from '../../../common/access/analytics-permissions.service';
import { AuthenticatedUser } from '../../../common/auth/auth.types';
import {
  AnalysisTask,
  DATE_BASES,
  REPORT_TIMEZONE,
  ReportScopeFilter,
  calculateOverview,
  calculatePersonalInsights,
  calculateProjectInsights,
  filterTasksByReportScope,
  isValidCalendarDate,
  resolveVietnamDateRangeBounds,
  validateSourceTasks,
} from '../../analysis/analysis.calculator';
import { WorkspaceClient } from '../../../common/clients/workspace.client';
import { AnalysisSource } from '../../analysis/analysis.module';
import { CreateReportVersionDto } from '../dtos/create-report-version.dto';
import { CreateReportDto, CreateReportScopeDto } from '../dtos/create-report.dto';
import { ReportExportFormat } from '../dtos/export-report-query.dto';
import { RefreshReportDto } from '../dtos/refresh-report.dto';
import { UpdateReportDto } from '../dtos/update-report.dto';
import {
  DeleteDraftResult,
  MemberCommentResult,
  PublicProjectReportSummary,
  ReportMemberCommentRecord,
  ReportShareResult,
  ReportStatusTransitionResult,
  ReportAuditChangesRecord,
  ReportListResult,
  ReportRecord,
  ReportSnapshotRecord,
  ReportVersionHistoryResult,
  UpdateDraftResult,
} from '../interfaces/report.types';
import { ReportsRepository } from '../repositories/reports.repository';
import { ReportType } from '../schemas/report.schema';
import { ReportsExportService } from './reports-export.service';

@Injectable()
export class ReportsService {
  private readonly exporter: ReportsExportService;

  constructor(
    private readonly repository: ReportsRepository,
    private readonly access: AnalyticsPermissionsService,
    private readonly source: AnalysisSource,
    @Optional() exporter?: ReportsExportService,
    @Optional() private readonly workspace?: WorkspaceClient,
  ) {
    this.exporter = exporter ?? new ReportsExportService();
  }

  private normalizeProjectId(projectId: string): string {
    const trimmed = projectId.trim();
    if (!trimmed) {
      throw new BadRequestException('Project ID must not be blank');
    }
    return trimmed;
  }

  private normalizeScope(rawScope?: CreateReportScopeDto): ReportScopeFilter {
    if (!rawScope || rawScope.mode === 'ALL') {
      if (
        rawScope &&
        (rawScope.fromDate !== undefined ||
          rawScope.toDate !== undefined ||
          rawScope.dateBasis !== undefined ||
          rawScope.periodLabel !== undefined)
      ) {
        throw new BadRequestException(
          'ALL scope must not include fromDate, toDate, dateBasis, or periodLabel',
        );
      }
      return { mode: 'ALL' };
    }

    if (rawScope.mode !== 'DATE_RANGE') {
      throw new BadRequestException('Unsupported report scope mode');
    }

    const { fromDate, toDate, dateBasis } = rawScope;
    if (!fromDate || !toDate || !dateBasis) {
      throw new BadRequestException('DATE_RANGE scope requires fromDate, toDate, and dateBasis');
    }
    if (!(DATE_BASES as readonly string[]).includes(dateBasis)) {
      throw new BadRequestException('Invalid dateBasis');
    }
    if (!isValidCalendarDate(fromDate) || !isValidCalendarDate(toDate)) {
      throw new BadRequestException('fromDate and toDate must be valid calendar dates (YYYY-MM-DD)');
    }
    if (fromDate > toDate) {
      throw new BadRequestException('fromDate must be earlier than or equal to toDate');
    }

    try {
      resolveVietnamDateRangeBounds(fromDate, toDate);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid date range');
    }

    let periodLabel: string | undefined;
    if (rawScope.periodLabel !== undefined) {
      const trimmedLabel = rawScope.periodLabel.trim();
      if (!trimmedLabel) {
        throw new BadRequestException('periodLabel must not be blank when provided');
      }
      if (trimmedLabel.length > 120) {
        throw new BadRequestException('periodLabel must be at most 120 characters');
      }
      periodLabel = trimmedLabel;
    }

    return {
      mode: 'DATE_RANGE',
      fromDate,
      toDate,
      dateBasis,
      timezone: REPORT_TIMEZONE,
      ...(periodLabel ? { periodLabel } : {}),
    };
  }

  private extractStoredScopeFilter(snapshot: ReportSnapshotRecord): ReportScopeFilter {
    if (snapshot.scope === 'DATE_RANGE' && snapshot.dateRange) {
      return {
        mode: 'DATE_RANGE',
        fromDate: snapshot.dateRange.fromDate,
        toDate: snapshot.dateRange.toDate,
        dateBasis: snapshot.dateRange.dateBasis,
        timezone: REPORT_TIMEZONE,
        ...(snapshot.dateRange.periodLabel ? { periodLabel: snapshot.dateRange.periodLabel } : {}),
      };
    }
    return { mode: 'ALL' };
  }

  private async captureValidatedSnapshot(params: {
    projectId: string;
    context: PermissionContext;
    type: ReportType;
    subjectUserId?: string;
    scopeFilter: ReportScopeFilter;
    emptyErrorPrefix: string;
    authorization?: string;
  }): Promise<ReportSnapshotRecord> {
    const { tasks: rawSourceTasks, sourceQuality } =
      typeof this.source.load === 'function'
        ? await this.source.load(params.projectId)
        : { tasks: await this.source.tasks(params.projectId), sourceQuality: undefined };
    let validatedSourceTasks: AnalysisTask[];
    try {
      validatedSourceTasks = validateSourceTasks(rawSourceTasks);
    } catch {
      throw new ServiceUnavailableException('Task analytics source returned invalid data');
    }

    const { tasks, dataQuality: scopeQuality } = filterTasksByReportScope(validatedSourceTasks, {
      type: params.type,
      subjectUserId: params.subjectUserId,
      scope: params.scopeFilter,
    });
    const dataQuality = sourceQuality ? { ...scopeQuality, ...sourceQuality } : scopeQuality;

    if (!tasks.length) {
      const missingNote =
        dataQuality.excludedByMissingBasisCount > 0
          ? ` (${dataQuality.excludedByMissingBasisCount} candidate task(s) lacked ${params.scopeFilter.mode === 'DATE_RANGE' ? params.scopeFilter.dateBasis : 'timestamp'} data)`
          : '';
      throw new UnprocessableEntityException(`${params.emptyErrorPrefix}${missingNote}`);
    }

    const overview = calculateOverview(tasks);
    const referenceMs = Date.parse(overview.computedAt);
    const { memberNames, projectName } = await this.loadDisplayNames(params.projectId, params.authorization);

    return {
      scope: params.scopeFilter.mode,
      ...(params.scopeFilter.mode === 'DATE_RANGE'
        ? {
            dateRange: {
              fromDate: params.scopeFilter.fromDate,
              toDate: params.scopeFilter.toDate,
              dateBasis: params.scopeFilter.dateBasis,
              timezone: params.scopeFilter.timezone,
              ...(params.scopeFilter.periodLabel ? { periodLabel: params.scopeFilter.periodLabel } : {}),
            },
          }
        : {}),
      dataSource: 'BOARD',
      tasks,
      overview,
      dataQuality,
      ...(params.type === 'PROJECT'
        ? { projectInsights: calculateProjectInsights(tasks, referenceMs) }
        : {
            personalInsights: calculatePersonalInsights(
              tasks,
              params.subjectUserId ?? '',
              referenceMs,
            ),
          }),
      ...(memberNames ? { memberNames } : {}),
      ...(projectName ? { projectName } : {}),
    };
  }

  private async loadDisplayNames(
    projectId: string,
    authorization?: string,
  ): Promise<{ memberNames?: Record<string, string>; projectName?: string }> {
    if (!this.workspace || !authorization) return {};
    const [memberNames, projectName] = await Promise.all([
      this.workspace.getProjectMemberNames(projectId, authorization),
      this.workspace.getProjectName(projectId, authorization),
    ]);
    return {
      ...(Object.keys(memberNames).length ? { memberNames } : {}),
      ...(projectName ? { projectName } : {}),
    };
  }

  async create(
    rawProjectId: string,
    dto: CreateReportDto,
    user: AuthenticatedUser,
  ): Promise<ReportRecord> {
    const projectId = this.normalizeProjectId(rawProjectId);
    const context = await this.access.require(user, projectId, 'report.create');

    const subjectUserId = dto.subjectUserId?.trim();
    if ((dto.type === 'PERSONAL') !== Boolean(subjectUserId)) {
      throw new BadRequestException('PERSONAL requires subjectUserId; PROJECT must omit it');
    }

    const title = dto.title.trim();
    if (!title) {
      throw new BadRequestException('Title must not be blank');
    }

    const scopeFilter = this.normalizeScope(dto.scope);
    const snapshot = await this.captureValidatedSnapshot({
      projectId,
      authorization: user.authorization,
      context,
      type: dto.type,
      subjectUserId,
      scopeFilter,
      emptyErrorPrefix: 'Not enough data to create a report',
    });

    return this.repository.create({
      projectId,
      seriesId: randomUUID(),
      version: 1,
      previousReportId: null,
      type: dto.type,
      ...(dto.type === 'PERSONAL' ? { subjectUserId } : {}),
      title,
      createdBy: user.id,
      snapshot,
    });
  }

  async list(
    rawProjectId: string,
    user: AuthenticatedUser,
    page = 1,
    limit = 20,
  ): Promise<ReportListResult> {
    const projectId = this.normalizeProjectId(rawProjectId);
    const context = await this.access.resolve(user, projectId);
    const permissions = context.permissions;

    if (!Number.isInteger(page) || page < 1 || page > 10000) {
      throw new BadRequestException('Invalid page');
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('Invalid limit');
    }

    const alternatives: Record<string, unknown>[] = [];
    if (permissions.includes('report.read.project')) alternatives.push({ type: 'PROJECT' });
    if (permissions.includes('report.read.own')) {
      alternatives.push({ type: 'PERSONAL', subjectUserId: user.id });
    }
    if (permissions.includes('report.read.member')) alternatives.push({ type: 'PERSONAL' });
    if (permissions.includes('report.read.shared')) {
      alternatives.push({ type: 'PERSONAL', viewerGrants: user.id });
    }

    if (!permissions.includes('report.read.all') && !alternatives.length) {
      return { items: [], page, limit, total: 0 };
    }

    const filter: Record<string, unknown> = {
      projectId,
      ...(permissions.includes('report.read.draft') ? {} : { status: 'PUBLISHED' }),
      ...(permissions.includes('report.read.all') ? {} : { $or: alternatives }),
    };

    const { items, total } = await this.repository.findPaged(filter, page, limit);
    return { items, page, limit, total };
  }

  async detail(
    rawProjectId: string,
    reportId: string,
    user: AuthenticatedUser,
  ): Promise<ReportRecord | PublicProjectReportSummary> {
    const projectId = this.normalizeProjectId(rawProjectId);
    const context = await this.access.resolve(user, projectId);
    if (!Types.ObjectId.isValid(reportId)) {
      throw new NotFoundException('Report not found');
    }

    const report = await this.repository.findByIdInProject(reportId, projectId);
    if (!report || !canReadReport(context, user.id, report)) {
      throw new NotFoundException('Report not found');
    }

    const enrichedReport = this.exporter.ensureEnrichedSnapshot(report);

    if (!context.permissions.includes('report.read.all') && enrichedReport.type === 'PROJECT') {
      return {
        _id: enrichedReport._id,
        seriesId: enrichedReport.seriesId,
        version: enrichedReport.version,
        title: enrichedReport.title,
        type: enrichedReport.type,
        status: enrichedReport.status,
        scope: enrichedReport.snapshot.scope,
        ...(enrichedReport.snapshot.dateRange
          ? { dateRange: enrichedReport.snapshot.dateRange }
          : {}),
        overview: enrichedReport.snapshot.overview,
        ...(enrichedReport.snapshot.projectInsights
          ? { projectSummary: enrichedReport.snapshot.projectInsights.summary }
          : {}),
        ...(enrichedReport.publishedAt ? { publishedAt: enrichedReport.publishedAt } : {}),
        ...this.ownMemberComment(enrichedReport, user.id),
      };
    }

    return enrichedReport;
  }

  async exportReport(
    rawProjectId: string,
    reportId: string,
    format: ReportExportFormat,
    user: AuthenticatedUser,
  ): Promise<StreamableFile> {
    const projectId = this.normalizeProjectId(rawProjectId);
    const context = await this.access.require(user, projectId, 'report.export');

    if (!Types.ObjectId.isValid(reportId)) {
      throw new NotFoundException('Report not found');
    }

    const report = await this.repository.findByIdInProject(reportId, projectId);
    if (!report || !canReadReport(context, user.id, report)) {
      throw new NotFoundException('Report not found');
    }

    const canReadAllDetails =
      context.permissions.includes('report.read.all') || report.type === 'PERSONAL';

    const generated = this.exporter.generateExportFile({
      report,
      format,
      canReadAllDetails,
    });

    return new StreamableFile(generated.buffer, {
      type: generated.mimeType,
      disposition: `attachment; filename="${generated.filename}"`,
    });
  }

  async refresh(
    rawProjectId: string,
    reportId: string,
    dto: RefreshReportDto,
    user: AuthenticatedUser,
  ): Promise<ReportRecord> {
    const projectId = this.normalizeProjectId(rawProjectId);
    const context = await this.access.require(user, projectId, 'report.update');

    if (!Types.ObjectId.isValid(reportId)) {
      throw new NotFoundException('Report not found');
    }
    if (!Number.isInteger(dto.revision) || dto.revision < 1) {
      throw new BadRequestException('Revision is required');
    }

    const existing = await this.repository.findByIdInProject(reportId, projectId);
    if (!existing) {
      throw new NotFoundException('Report not found');
    }
    if (existing.status !== 'DRAFT' || existing.revision !== dto.revision) {
      throw new ConflictException('Report is not editable or revision changed; reload the report');
    }

    const scopeFilter = this.extractStoredScopeFilter(existing.snapshot);
    const freshSnapshot = await this.captureValidatedSnapshot({
      projectId,
      authorization: user.authorization,
      context,
      type: existing.type,
      subjectUserId: existing.subjectUserId,
      scopeFilter,
      emptyErrorPrefix: 'Not enough data to refresh report snapshot',
    });

    const updated = await this.repository.refreshDraftByRevision({
      reportId,
      projectId,
      revision: dto.revision,
      actorId: user.id,
      snapshot: freshSnapshot,
      previousTaskCount: existing.snapshot.tasks.length,
      invalidatedAiStatus: existing.aiStatus,
    });

    if (!updated) {
      throw new ConflictException('Report is not editable or revision changed; reload the report');
    }

    return updated;
  }

  async createVersion(
    rawProjectId: string,
    reportId: string,
    dto: CreateReportVersionDto,
    user: AuthenticatedUser,
  ): Promise<ReportRecord> {
    const projectId = this.normalizeProjectId(rawProjectId);
    const context = await this.access.require(user, projectId, 'report.create');

    if (!Types.ObjectId.isValid(reportId)) {
      throw new NotFoundException('Report not found');
    }

    let nextTitleOverride: string | undefined;
    if (dto?.title !== undefined) {
      nextTitleOverride = dto.title.trim();
      if (!nextTitleOverride) {
        throw new BadRequestException('Title must not be blank');
      }
    }

    const baseReport = await this.repository.findByIdInProject(reportId, projectId);
    if (!baseReport || !canReadReport(context, user.id, baseReport)) {
      throw new NotFoundException('Report not found');
    }

    const seriesId = baseReport.seriesId || String(baseReport._id);
    const baseFloorVersion = baseReport.version || 1;

    if (dto?.expectedLatestVersion !== undefined) {
      const currentLatest = Math.max(
        baseFloorVersion,
        await this.repository.findLatestVersionInSeries(projectId, seriesId),
      );
      if (dto.expectedLatestVersion !== currentLatest) {
        throw new ConflictException(
          'A newer version already exists in this report series; reload version history',
        );
      }
    }

    const scopeFilter = this.extractStoredScopeFilter(baseReport.snapshot);
    const freshSnapshot = await this.captureValidatedSnapshot({
      projectId,
      authorization: user.authorization,
      context,
      type: baseReport.type,
      subjectUserId: baseReport.subjectUserId,
      scopeFilter,
      emptyErrorPrefix: 'Not enough data to create a new report version',
    });

    const previousId = String(baseReport._id);
    const allocationResult =
      typeof this.repository.allocateNextVersionInSeries === 'function'
        ? await this.repository.allocateNextVersionInSeries({
            projectId,
            seriesId,
            floorVersion: baseFloorVersion,
            parentReportId: previousId,
            expectedLatestVersion: dto?.expectedLatestVersion,
          })
        : {
            version:
              Math.max(
                baseFloorVersion,
                await this.repository.findLatestVersionInSeries(projectId, seriesId),
              ) + 1,
          };

    const nextVersion =
      typeof allocationResult === 'number' ? allocationResult : allocationResult.version;
    const reservationLinkId =
      typeof allocationResult === 'object' && allocationResult !== null
        ? allocationResult.reservationLinkId
        : undefined;

    return this.repository.create(
      {
        projectId,
        seriesId,
        version: nextVersion,
        previousReportId: previousId,
        type: baseReport.type,
        ...(baseReport.subjectUserId ? { subjectUserId: baseReport.subjectUserId } : {}),
        title: nextTitleOverride ?? baseReport.title,
        createdBy: user.id,
        snapshot: freshSnapshot,
        auditEvents: [
          {
            action: 'CREATE_VERSION',
            actorId: user.id,
            at: new Date(),
            revision: 1,
            changes: {
              previousReportId: previousId,
              version: nextVersion,
            },
          },
        ],
      },
      reservationLinkId,
    );
  }

  async listVersions(
    rawProjectId: string,
    reportId: string,
    user: AuthenticatedUser,
  ): Promise<ReportVersionHistoryResult> {
    const projectId = this.normalizeProjectId(rawProjectId);
    const context = await this.access.resolve(user, projectId);

    if (!Types.ObjectId.isValid(reportId)) {
      throw new NotFoundException('Report not found');
    }

    const target = await this.repository.findByIdInProject(reportId, projectId);
    if (!target || !canReadReport(context, user.id, target)) {
      throw new NotFoundException('Report not found');
    }

    const seriesId = target.seriesId || String(target._id);
    const [allInSeries, durableLatestVersion] = await Promise.all([
      this.repository.findSeriesInProject(projectId, seriesId),
      this.repository.findLatestVersionInSeries(projectId, seriesId),
    ]);
    const visibleItems = allInSeries
      .filter((doc) => canReadReport(context, user.id, doc))
      .map((doc) => ({
        _id: doc._id,
        seriesId: doc.seriesId || seriesId,
        version: doc.version || 1,
        previousReportId: doc.previousReportId ?? null,
        title: doc.title,
        type: doc.type,
        status: doc.status,
        ...(doc.subjectUserId ? { subjectUserId: doc.subjectUserId } : {}),
        ...(doc.snapshot
          ? {
              snapshot: {
                scope: doc.snapshot.scope,
                ...(doc.snapshot.dateRange ? { dateRange: doc.snapshot.dateRange } : {}),
              },
            }
          : {}),
        revision: doc.revision,
        aiStatus: doc.aiStatus,
        lastRefreshedAt: doc.lastRefreshedAt ?? null,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      }));

    const maxVisibleVersion = visibleItems.reduce(
      (max, item) => Math.max(max, item.version),
      target.version || 1,
    );
    const canSeeSeriesWaterMark =
      context.permissions.includes('report.read.draft') ||
      context.permissions.includes('report.create');

    return {
      seriesId,
      latestVersion: canSeeSeriesWaterMark
        ? Math.max(durableLatestVersion, maxVisibleVersion)
        : maxVisibleVersion,
      items: visibleItems,
    };
  }

  async update(
    rawProjectId: string,
    reportId: string,
    dto: UpdateReportDto,
    user: AuthenticatedUser,
  ): Promise<UpdateDraftResult> {
    const projectId = this.normalizeProjectId(rawProjectId);
    await this.access.require(user, projectId, 'report.update');

    if (!Types.ObjectId.isValid(reportId)) {
      throw new NotFoundException('Report not found');
    }
    if (dto.title !== undefined && !dto.title.trim()) {
      throw new BadRequestException('Title must not be blank');
    }
    if (dto.title === undefined && dto.ownerComment === undefined) {
      throw new BadRequestException('No changes supplied');
    }

    const changes: ReportAuditChangesRecord = {
      ...(dto.title === undefined ? {} : { title: dto.title.trim() }),
      ...(dto.ownerComment === undefined ? {} : { ownerComment: dto.ownerComment }),
    };

    const result = await this.repository.updateDraftByRevision({
      reportId,
      projectId,
      revision: dto.revision,
      actorId: user.id,
      changes,
    });

    if (!result) {
      throw new ConflictException('Report is not editable or revision changed; reload the report');
    }

    return { id: result._id, revision: result.revision };
  }

  async finalize(
    rawProjectId: string,
    reportId: string,
    revision: number,
    user: AuthenticatedUser,
  ): Promise<ReportStatusTransitionResult> {
    const projectId = this.normalizeProjectId(rawProjectId);
    await this.access.require(user, projectId, 'report.finalize');
    const report = await this.findReportOrThrow(projectId, reportId);
    if (report.status !== 'DRAFT') {
      throw new ConflictException('Chỉ báo cáo nháp mới được chốt.');
    }
    const updated = await this.repository.transitionByRevision({
      reportId,
      projectId,
      revision,
      fromStatus: 'DRAFT',
      set: { status: 'FINALIZED', finalizedAt: new Date(), finalizedBy: user.id },
      action: 'FINALIZE',
      actorId: user.id,
      changes: { fromStatus: 'DRAFT', toStatus: 'FINALIZED' },
    });
    if (!updated) {
      throw new ConflictException('Report is not editable or revision changed; reload the report');
    }
    return {
      id: updated._id,
      status: updated.status,
      revision: updated.revision,
      finalizedAt: updated.finalizedAt ?? null,
    };
  }

  async publish(
    rawProjectId: string,
    reportId: string,
    revision: number,
    user: AuthenticatedUser,
  ): Promise<ReportStatusTransitionResult> {
    const projectId = this.normalizeProjectId(rawProjectId);
    await this.access.require(user, projectId, 'report.publish');
    const report = await this.findReportOrThrow(projectId, reportId);
    if (report.status === 'DRAFT') {
      throw new ConflictException('Cần chốt báo cáo trước khi công bố.');
    }
    if (report.status !== 'FINALIZED') {
      throw new ConflictException('Báo cáo đã được công bố.');
    }
    const updated = await this.repository.transitionByRevision({
      reportId,
      projectId,
      revision,
      fromStatus: 'FINALIZED',
      set: { status: 'PUBLISHED', publishedAt: new Date(), publishedBy: user.id },
      action: 'PUBLISH',
      actorId: user.id,
      changes: { fromStatus: 'FINALIZED', toStatus: 'PUBLISHED' },
    });
    if (!updated) {
      throw new ConflictException('Report status or revision changed; reload the report');
    }
    return {
      id: updated._id,
      status: updated.status,
      revision: updated.revision,
      finalizedAt: updated.finalizedAt ?? null,
      publishedAt: updated.publishedAt ?? null,
    };
  }

  async upsertMemberComment(
    rawProjectId: string,
    reportId: string,
    rawMemberId: string,
    revision: number,
    rawContent: string,
    user: AuthenticatedUser,
  ): Promise<MemberCommentResult> {
    const projectId = this.normalizeProjectId(rawProjectId);
    await this.access.require(user, projectId, 'report.update');
    const memberId = (rawMemberId ?? '').trim();
    if (!memberId || memberId.length > 120) {
      throw new BadRequestException('Invalid memberId');
    }
    const report = await this.findReportOrThrow(projectId, reportId);
    if (report.type !== 'PROJECT') {
      throw new BadRequestException(
        'Nhận xét theo thành viên chỉ dùng cho báo cáo dự án; báo cáo cá nhân dùng ownerComment.',
      );
    }
    if (report.status !== 'DRAFT') {
      throw new ConflictException('Report is not editable or revision changed; reload the report');
    }
    const memberIds = new Set(report.snapshot.tasks.map((t) => t.assigneeId));
    if (!memberIds.has(memberId)) {
      throw new BadRequestException('Thành viên không có công việc trong snapshot của báo cáo này.');
    }

    const content = (rawContent ?? '').trim();
    const now = new Date();
    const existing = (report.memberComments ?? []).filter((c) => c.memberId !== memberId);
    const next: ReportMemberCommentRecord[] = content
      ? [...existing, { memberId, content, updatedBy: user.id, updatedAt: now }]
      : existing;

    const updated = await this.repository.transitionByRevision({
      reportId,
      projectId,
      revision,
      fromStatus: 'DRAFT',
      set: { memberComments: next },
      action: 'MEMBER_COMMENT',
      actorId: user.id,
      changes: { memberId, memberComment: content },
    });
    if (!updated) {
      throw new ConflictException('Report is not editable or revision changed; reload the report');
    }
    return { id: updated._id, revision: updated.revision, memberComments: updated.memberComments ?? next };
  }

  async shareReport(
    rawProjectId: string,
    reportId: string,
    revision: number,
    rawViewerIds: string[],
    user: AuthenticatedUser,
  ): Promise<ReportShareResult> {
    const projectId = this.normalizeProjectId(rawProjectId);
    await this.access.require(user, projectId, 'report.share');
    const report = await this.findReportOrThrow(projectId, reportId);
    if (report.type !== 'PERSONAL') {
      throw new BadRequestException(
        'Chỉ chia sẻ được báo cáo cá nhân; báo cáo dự án hiển thị theo quyền report.read.project.',
      );
    }
    const viewerIds = [...new Set((rawViewerIds ?? []).map((id) => (typeof id === 'string' ? id.trim() : '')))];
    if (viewerIds.some((id) => !id || id.length > 120)) {
      throw new BadRequestException('Invalid viewerIds');
    }
    const grants = viewerIds.filter((id) => id !== report.subjectUserId);
    const updated = await this.repository.setViewerGrantsByRevision({
      reportId,
      projectId,
      revision,
      viewerIds: grants,
      actorId: user.id,
    });
    if (!updated) {
      throw new ConflictException('Report is not editable or revision changed; reload the report');
    }
    return { id: updated._id, revision: updated.revision, viewerGrants: updated.viewerGrants ?? grants };
  }

  private async findReportOrThrow(projectId: string, reportId: string): Promise<ReportRecord> {
    if (!Types.ObjectId.isValid(reportId)) {
      throw new NotFoundException('Report not found');
    }
    const report = await this.repository.findByIdInProject(reportId, projectId);
    if (!report) {
      throw new NotFoundException('Report not found');
    }
    return report;
  }

  private ownMemberComment(
    report: ReportRecord,
    userId: string,
  ): { myMemberComment?: { content: string; updatedAt: Date } } {
    if (report.status !== 'PUBLISHED') return {};
    const own = (report.memberComments ?? []).find((c) => c.memberId === userId);
    return own ? { myMemberComment: { content: own.content, updatedAt: own.updatedAt } } : {};
  }

  async remove(
    rawProjectId: string,
    reportId: string,
    revision: number,
    user: AuthenticatedUser,
  ): Promise<DeleteDraftResult> {
    const projectId = this.normalizeProjectId(rawProjectId);
    await this.access.require(user, projectId, 'report.delete');

    if (!Types.ObjectId.isValid(reportId)) {
      throw new NotFoundException('Report not found');
    }
    if (!Number.isInteger(revision) || revision < 1) {
      throw new BadRequestException('Revision is required');
    }

    const deleted = await this.repository.deleteDraftByRevision({
      reportId,
      projectId,
      revision,
    });

    if (!deleted) {
      throw new ConflictException('Report is not editable or revision changed');
    }

    return { deleted: true };
  }
}
