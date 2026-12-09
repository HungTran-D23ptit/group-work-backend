import { Injectable } from '@nestjs/common';
import {
  AnalysisTask,
  PersonalReportInsights,
  ProjectReportInsights,
  TaskStatus,
  TaskTrace,
  TimelinessLabel,
  calculatePersonalInsights,
  calculateProjectInsights,
  evaluateTaskAssessment,
} from '../../analysis/analysis.calculator';
import { ReportExportFormat } from '../dtos/export-report-query.dto';
import { ReportRecord } from '../interfaces/report.types';
import { PALETTE, PdfReport, TableRow } from './report-pdf.renderer';
import { buildStyledXlsx, CellValue, WorksheetSpec } from './report-xlsx.renderer';

export interface GeneratedReportFile {
  buffer: Buffer;
  mimeType: string;
  filename: string;
}

const STATUS_LABELS_VI: Record<TaskStatus, string> = {
  BACKLOG: 'Chờ lên lịch',
  TODO: 'Cần làm',
  IN_PROGRESS: 'Đang thực hiện',
  IN_REVIEW: 'Đã nộp · Chờ duyệt',
  DONE: 'Đã được duyệt',
};

const TIMELINESS_LABELS_VI: Record<TimelinessLabel, string> = {
  ON_TIME: 'Đúng hạn (10đ)',
  LATE_0_24H: 'Nộp trễ <= 24h (9đ)',
  LATE_24_48H: 'Nộp trễ 24-48h (8đ)',
  LATE_48_72H: 'Nộp trễ 48-72h (7đ)',
  LATE_OVER_72H: 'Nộp trễ > 72h (6đ)',
  AWAITING_REVIEW: 'Đang chờ duyệt',
  OVERDUE_UNSUBMITTED: 'Quá hạn chưa nộp',
  IN_PROGRESS_ON_TRACK: 'Trong hạn',
  MISSING_SUBMISSION_EVIDENCE: 'Thiếu mốc nộp duyệt',
};

const REPORT_STATUS_VI: Record<string, string> = {
  DRAFT: 'Bản nháp',
  FINALIZED: 'Đã chốt',
  PUBLISHED: 'Đã công bố',
};

const PRIORITY_LABELS_VI: Record<string, string> = {
  URGENT: 'Khẩn cấp',
  HIGH: 'Cao',
  MEDIUM: 'Trung bình',
  LOW: 'Thấp',
  NONE: 'Chưa đặt',
};

function sumTraces(tasks: readonly AnalysisTask[]): TaskTrace & { tracedTaskCount: number } {
  const total = { evidenceCount: 0, approvedEvidenceCount: 0, tracedTaskCount: 0 };
  for (const t of tasks) {
    if (!t.trace) continue;
    total.tracedTaskCount += 1;
    total.evidenceCount += t.trace.evidenceCount;
    total.approvedEvidenceCount += t.trace.approvedEvidenceCount;
  }
  return total;
}

function evidenceCell(trace?: TaskTrace | null): string {
  return trace ? `${trace.approvedEvidenceCount}/${trace.evidenceCount}` : '—';
}

const DATE_BASIS_VI: Record<string, string> = {
  CREATED_AT: 'Theo ngày tạo công việc',
  SUBMITTED_AT: 'Theo ngày nộp bài',
  APPROVED_AT: 'Theo ngày trưởng nhóm duyệt',
};

function formatVnDateTime(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const vnMs = d.getTime() + 7 * 3600 * 1000;
  const vn = new Date(vnMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
}

function formatScopeText(report: ReportRecord): string {
  const snap = report.snapshot;
  if (snap.scope === 'DATE_RANGE' && snap.dateRange) {
    const { fromDate, toDate, dateBasis, periodLabel } = snap.dateRange;
    const basis = DATE_BASIS_VI[dateBasis] ?? dateBasis;
    return `${periodLabel ? `${periodLabel} · ` : ''}${ymdToVn(fromDate)} đến ${ymdToVn(toDate)} (${basis}, múi giờ VN)`;
  }
  return 'Toàn bộ công việc tại thời điểm chụp';
}

let activeMemberNames: Record<string, string> = {};

function memberLabel(id?: string | null): string {
  if (!id) return '—';
  return activeMemberNames[id] ?? activeMemberNames[id.toLowerCase()] ?? id;
}

function memberShort(id?: string | null): string {
  return memberLabel(id);
}

function projectLabel(report: ReportRecord): string {
  return report.snapshot.projectName ?? report.projectId;
}

function formatVnDate(iso?: string | Date | null): string {
  const full = formatVnDateTime(iso);
  return full === '—' ? full : full.slice(0, 10);
}

function ymdToVn(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd;
}

function formatPeriod(report: ReportRecord): string {
  const snap = report.snapshot;
  if (snap.scope === 'DATE_RANGE' && snap.dateRange) {
    const { fromDate, toDate, periodLabel } = snap.dateRange;
    return `${periodLabel ? `${periodLabel}: ` : ''}từ ngày ${ymdToVn(fromDate)} đến ngày ${ymdToVn(toDate)}`;
  }
  return `toàn bộ công việc tính đến ${formatVnDateTime(snap.overview.computedAt)}`;
}

function capitalize(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text;
}

function dataSourceLabel(report: ReportRecord): string {
  return report.snapshot.dataSource === 'BOARD' ? 'Dữ liệu công việc thật' : 'Bộ dữ liệu mẫu thử nghiệm';
}

function vnDateLine(iso: string): string {
  const d = formatVnDate(iso);
  const [dd, mm, yyyy] = d.split('/');
  return dd ? `Ngày ${dd} tháng ${mm} năm ${yyyy}` : '';
}

function sanitizeFilenameSlug(raw: string): string {
  const ascii = stripVietnameseDiacritics(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return ascii || 'bao-cao';
}

function stripVietnameseDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/—/g, '-')
    .replace(/·/g, '|')
    .replace(/[^\x20-\x7E]/g, ' ');
}

@Injectable()
export class ReportsExportService {
  ensureEnrichedSnapshot(report: ReportRecord): ReportRecord {
    const snap = report.snapshot;
    const refMs = Number.isFinite(Date.parse(snap.overview.computedAt))
      ? Date.parse(snap.overview.computedAt)
      : Date.now();

    const tasks = snap.tasks;
    if (
      report.type === 'PROJECT' &&
      (!snap.projectInsights || !Array.isArray(snap.projectInsights.urgentTasks))
    ) {
      return {
        ...report,
        snapshot: {
          ...snap,
          tasks,
          projectInsights: calculateProjectInsights(tasks, refMs),
        },
      };
    }

    if (
      report.type === 'PERSONAL' &&
      (!snap.personalInsights ||
        typeof snap.personalInsights.openTasksCount !== 'number')
    ) {
      const subjectId = report.subjectUserId ?? '';
      return {
        ...report,
        snapshot: {
          ...snap,
          tasks,
          personalInsights: calculatePersonalInsights(tasks, subjectId, refMs),
        },
      };
    }

    return report;
  }

  generateExportFile(params: {
    report: ReportRecord;
    format: ReportExportFormat;
    canReadAllDetails: boolean;
  }): GeneratedReportFile {
    activeMemberNames = params.report.snapshot.memberNames ?? {};
    try {
      return this.buildFile(params);
    } finally {
      activeMemberNames = {};
    }
  }

  private buildFile(params: {
    report: ReportRecord;
    format: ReportExportFormat;
    canReadAllDetails: boolean;
  }): GeneratedReportFile {
    const enriched = this.ensureEnrichedSnapshot(params.report);
    const sheets =
      enriched.type === 'PROJECT'
        ? this.buildProjectSheets(enriched, params.canReadAllDetails)
        : this.buildPersonalSheets(enriched);

    const typePrefix = enriched.type === 'PROJECT' ? 'du-an' : `ca-nhan-${sanitizeFilenameSlug(memberLabel(enriched.subjectUserId ?? 'member'))}`;
    const baseName = `bao-cao-${typePrefix}-${sanitizeFilenameSlug(enriched.title)}-v${enriched.version || 1}`;

    if (params.format === 'pdf') {
      return {
        buffer:
          enriched.type === 'PROJECT'
            ? this.buildProjectPdf(enriched, params.canReadAllDetails)
            : this.buildPersonalPdf(enriched),
        mimeType: 'application/pdf',
        filename: `${baseName}.pdf`,
      };
    }

    return {
      buffer: buildStyledXlsx(sheets, this.documentTitle(enriched)),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename: `${baseName}.xlsx`,
    };
  }

  private documentTitle(report: ReportRecord): string {
    return report.type === 'PROJECT'
      ? `Báo cáo tổng thể dự án ${projectLabel(report)} — ${report.title}`
      : `Báo cáo đóng góp cá nhân ${memberLabel(report.subjectUserId)} — ${report.title}`;
  }

  private projectInsights(report: ReportRecord): ProjectReportInsights {
    return report.snapshot.projectInsights ?? calculateProjectInsights(report.snapshot.tasks, this.refMs(report));
  }

  private personalInsights(report: ReportRecord): PersonalReportInsights {
    return report.snapshot.personalInsights ?? calculatePersonalInsights(report.snapshot.tasks, report.subjectUserId ?? '', this.refMs(report));
  }

  private refMs(report: ReportRecord): number {
    const at = Date.parse(report.snapshot.overview.computedAt);
    return Number.isFinite(at) ? at : Date.now();
  }

  private infoPairs(report: ReportRecord, includeCreator: boolean): [string, string][] {
    const pairs: [string, string][] = [
      ['Dự án', projectLabel(report)],
      ['Tên báo cáo', report.title],
      ['Loại báo cáo', report.type === 'PROJECT' ? 'Tổng thể dự án' : 'Đóng góp cá nhân'],
    ];
    if (report.type === 'PERSONAL') pairs.push(['Thành viên được đánh giá', memberLabel(report.subjectUserId)]);
    pairs.push(
      ['Kỳ báo cáo', capitalize(formatPeriod(report))],
      ['Phạm vi dữ liệu', formatScopeText(report)],
      ['Phiên bản', `v${report.version || 1} (lần lưu nháp #${report.revision})`],
      ['Trạng thái báo cáo', REPORT_STATUS_VI[report.status] ?? report.status],
      ['Thời điểm chụp số liệu', `${formatVnDateTime(report.snapshot.overview.computedAt)} (giờ Việt Nam)`],
      ['Nguồn dữ liệu', dataSourceLabel(report)],
    );
    if (report.finalizedAt) pairs.push(['Thời điểm chốt', `${formatVnDateTime(report.finalizedAt)} (giờ Việt Nam)`]);
    if (report.publishedAt) pairs.push(['Thời điểm công bố', `${formatVnDateTime(report.publishedAt)} (giờ Việt Nam)`]);
    if (includeCreator) pairs.push(['Người lập báo cáo', memberLabel(report.createdBy)]);
    return pairs;
  }

  private projectMetrics(report: ReportRecord, insights: ProjectReportInsights): [string, CellValue, string][] {
    const ov = report.snapshot.overview;
    const s = insights.summary;
    return [
      ['Tổng công việc hiệu lực', ov.total, 'Không tính công việc đã hủy'],
      ['Đã được Owner duyệt', ov.done, 'Công việc hoàn tất nghiệm thu'],
      ['Tỷ lệ hoàn thành (%)', ov.completionRate, 'Done / Tổng công việc hiệu lực'],
      ['Tỷ lệ nộp đúng hạn (%)', s.onTimeRateAmongScored ?? '—', 'Nộp đúng hạn / Tổng việc đã duyệt có mốc nộp (khác với tỷ lệ hoàn thành)'],
      ['Đang thực hiện', s.inProgressOnlyCount, 'Đang triển khai, chưa nộp duyệt'],
      ['Đã nộp · Chờ duyệt', s.awaitingReviewCount, 'Không tính là quá hạn chưa nộp'],
      ['Chưa bắt đầu', s.notStartedCount, 'Chưa chuyển sang đang làm'],
      ['Hoàn thành đúng hạn', s.approvedOnTimeCount, 'Nộp trước hoặc đúng hạn áp dụng'],
      ['Hoàn thành nhưng nộp trễ', s.approvedLateCount, 'Đã Done nhưng mốc nộp vượt hạn'],
      ['Đang quá hạn chưa nộp', s.overdueUnsubmittedCount, 'Chưa nộp và đã quá hạn tại lúc chụp'],
      ['Sắp đến hạn (trong 72h tới)', s.dueSoonCount ?? 0, 'Chưa nộp và sắp chạm hạn chót'],
      ['Tổng việc cần xử lý ngay', s.urgentActionCount ?? s.overdueUnsubmittedCount, 'Quá hạn chưa nộp + Sắp đến hạn'],
      ['Số thành viên tham gia nhận việc', s.activeAssigneeCount, 'Tính trên các việc trong snapshot'],
      ['TB thời gian xử lý (giờ)', s.averageProcessingHours ?? '—', 'Từ lúc tạo đến lúc nộp (không phải giờ công thực tế)'],
      ['TB thời gian chờ duyệt (giờ)', s.averageReviewWaitHours ?? '—', 'Từ lúc nộp đến lúc Owner duyệt (tách biệt với trễ hạn)'],
      ...this.traceMetrics(report.snapshot.tasks.filter((t) => !t.cancelled)),
    ];
  }

  private traceMetrics(tasks: readonly AnalysisTask[]): [string, CellValue, string][] {
    const total = sumTraces(tasks);
    if (!total.tracedTaskCount) return [];
    return [
      ['Minh chứng còn hiệu lực', total.evidenceCount, 'Đã nộp + cần bổ sung + đã duyệt (không tính bản rút lại/thay thế)'],
      ['Minh chứng đã được duyệt', total.approvedEvidenceCount, 'Owner đã duyệt minh chứng'],
    ];
  }

  private personalMetrics(report: ReportRecord, insights: PersonalReportInsights): [string, CellValue, string][] {
    const ov = report.snapshot.overview;
    const p = insights.punctuality;
    return [
      ['Tổng công việc được giao', ov.total, 'Công việc hiệu lực của thành viên'],
      ['Đã được Owner duyệt', ov.done, 'Đã hoàn thành nghiệm thu'],
      ['Tỷ lệ hoàn thành cá nhân (%)', ov.completionRate, 'Done / Tổng việc được giao'],
      ['Tỷ lệ nộp đúng hạn (%)', p.onTimeRate ?? '—', 'Tính trên các việc đã duyệt có mốc nộp (khác với tỷ lệ hoàn thành)'],
      ['Điểm TB công việc đã duyệt (/10)', ov.approvedTaskAverage ?? 'Chưa đủ dữ liệu', 'Chưa phải điểm tổng kết cuối đợt (việc chưa duyệt không tính 0)'],
      ['Tổng công việc còn mở (chưa Done)', insights.openTasksCount, 'Chờ duyệt + Đang thực hiện + Chưa bắt đầu'],
      ['Đang nộp · Chờ Owner duyệt', insights.awaitingReviewCount, 'Đóng góp đã nộp đang chờ nghiệm thu'],
      ['Đang thực hiện', insights.inProgressOnlyCount, 'Đang làm, chưa nộp'],
      ['Chưa bắt đầu', insights.notStartedCount, 'Chưa bắt đầu triển khai'],
      ['Đang quá hạn chưa nộp', insights.overdueUnsubmittedCount, 'Chưa nộp và vượt hạn chót'],
      ['Đúng hạn (10 điểm)', p.onTimeCount, 'Nộp trước hoặc đúng hạn áp dụng'],
      ['Nộp trễ (0, 24] giờ (9 điểm)', p.lateUpTo24hCount, 'Trừ 1 điểm'],
      ['Nộp trễ (24, 48] giờ (8 điểm)', p.late24To48hCount, 'Trừ 2 điểm'],
      ['Nộp trễ (48, 72] giờ (7 điểm)', p.late48To72hCount, 'Trừ 3 điểm'],
      ['Nộp trễ > 72 giờ (6 điểm)', p.lateOver72hCount, 'Mức trừ tối đa 40%'],
      ['TB thời gian xử lý cá nhân (giờ)', insights.averageProcessingHours ?? '—', 'Từ tạo đến nộp'],
      ['TB thời gian chờ duyệt (giờ)', insights.averageReviewWaitHours ?? '—', 'Từ nộp đến duyệt (không tính phạt cá nhân)'],
      ...this.traceMetrics(
        report.snapshot.tasks.filter((t) => !t.cancelled && (!report.subjectUserId || t.assigneeId === report.subjectUserId)),
      ),
    ];
  }

  private taskTraceMap(report: ReportRecord): Map<string, TaskTrace | undefined> {
    return new Map(report.snapshot.tasks.map((t) => [t.id, t.trace]));
  }

  private memberTrace(report: ReportRecord, memberId: string): (TaskTrace & { tracedTaskCount: number }) | null {
    const total = sumTraces(report.snapshot.tasks.filter((t) => !t.cancelled && t.assigneeId === memberId));
    return total.tracedTaskCount ? total : null;
  }

  private memberCommentRows(report: ReportRecord, insights: ProjectReportInsights): { memberId: string; content: string; updatedAt?: Date }[] {
    const comments = report.memberComments ?? [];
    const order = insights.memberBreakdown.map((m) => m.assigneeId);
    return [...comments].sort((a, b) => {
      const ia = order.indexOf(a.memberId);
      const ib = order.indexOf(b.memberId);
      return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
    });
  }

  private dataQualityNote(report: ReportRecord, canReadAllDetails: boolean): string | null {
    const q = report.snapshot.dataQuality;
    if (!q) return null;
    const parts: string[] = [];
    if (q.excludedByMissingBasisCount > 0) parts.push(`${q.excludedByMissingBasisCount} công việc không có mốc thời gian tương ứng nên không đưa vào khoảng ngày báo cáo`);
    if ((q.sourceExcludedCount ?? 0) > 0) parts.push(`${q.sourceExcludedCount} công việc bị loại khi đọc dữ liệu nguồn (nhiều người phụ trách, chưa có người phụ trách hoặc thiếu hạn chót)`);
    if (q.dueHistoryUnavailable) parts.push('hạn áp dụng tính theo hạn hiện tại do nguồn chưa có lịch sử gia hạn');
    if (q.traceUnavailable) parts.push('không đọc được dữ liệu minh chứng nên cột minh chứng để trống');
    if (!parts.length) return null;
    const ids = canReadAllDetails && q.sourceExcludedTasks?.length ? ` Mã công việc bị loại: ${q.sourceExcludedTasks.map((t) => t.taskId).join(', ')}.` : '';
    return `Lưu ý dữ liệu: ${parts.join('; ')}.${ids}`;
  }

  private headerRows(kind: string, report: ReportRecord): WorksheetSpec['rows'] {
    const who = report.type === 'PERSONAL' ? `Thành viên: ${memberLabel(report.subjectUserId)}` : `Dự án: ${projectLabel(report)}`;
    return [
      { cells: [kind], kind: 'title' },
      { cells: [`${who} · Kỳ báo cáo: ${formatPeriod(report)}`], kind: 'subtitle' },
      {
        cells: [`${report.title} · Phiên bản v${report.version || 1} · ${REPORT_STATUS_VI[report.status] ?? report.status} · Chụp số liệu lúc ${formatVnDateTime(report.snapshot.overview.computedAt)}`],
        kind: 'subtitle',
      },
      { cells: [] },
    ];
  }

  private buildProjectSheets(report: ReportRecord, canReadAllDetails: boolean): WorksheetSpec[] {
    const refMs = this.refMs(report);
    const insights = this.projectInsights(report);

    const overviewRows: WorksheetSpec['rows'] = [
      ...this.headerRows('BÁO CÁO TỔNG THỂ DỰ ÁN', report),
      { cells: ['I. THÔNG TIN BÁO CÁO'], kind: 'section' },
      { cells: ['STT', 'Trường thông tin', 'Giá trị'], kind: 'header' },
      ...this.infoPairs(report, canReadAllDetails).map(([k, v], i) => ({ cells: [i + 1, k, v], kind: 'data' as const })),
      { cells: [] },
      { cells: ['II. CHỈ SỐ ĐIỀU PHỐI & TIẾN ĐỘ TOÀN DỰ ÁN'], kind: 'section' },
      { cells: ['STT', 'Chỉ số', 'Giá trị', 'Giải thích nghiệp vụ'], kind: 'header' },
      ...this.projectMetrics(report, insights).map(([k, v, note], i) => ({ cells: [i + 1, k, v, note], kind: 'data' as const })),
    ];
    const qualityNote = this.dataQualityNote(report, canReadAllDetails);
    if (qualityNote) overviewRows.push({ cells: [] }, { cells: [qualityNote], kind: 'note' });

    if (canReadAllDetails && report.ownerComment) {
      overviewRows.push(
        { cells: [] },
        { cells: ['III. NHẬN XÉT CỦA NGƯỜI LẬP BÁO CÁO'], kind: 'section' },
        { cells: [report.ownerComment], kind: 'note' },
      );
    }

    const sheets: WorksheetSpec[] = [{ name: 'Tổng quan dự án', rows: overviewRows }];
    if (!canReadAllDetails) return sheets;

    const urgentRows: WorksheetSpec['rows'] = [
      ...this.headerRows('DANH SÁCH VIỆC CẦN XỬ LÝ NGAY (QUÁ HẠN & SẮP ĐẾN HẠN)', report),
      {
        cells: ['STT', 'Mã công việc', 'Tên công việc', 'Tình trạng khẩn', 'Mức ưu tiên', 'Người phụ trách', 'Trạng thái', 'Hạn chót (VN)', 'Số ngày trễ / Còn lại', 'Yêu cầu bổ sung', 'Ghi chú công việc'],
        kind: 'header',
      },
      ...(insights.urgentTasks.length > 0
        ? insights.urgentTasks.map((u, i) => ({
            kind: 'data' as const,
            cells: [
              i + 1,
              u.taskId,
              u.title ?? '—',
              u.urgencyType === 'OVERDUE' ? 'Quá hạn chưa nộp' : 'Sắp đến hạn (<= 72h)',
              PRIORITY_LABELS_VI[u.priority] ?? u.priority,
              memberLabel(u.assigneeId),
              STATUS_LABELS_VI[u.status] ?? u.status,
              formatVnDateTime(u.dueAt),
              u.urgencyType === 'OVERDUE' ? `Trễ ${u.overdueDays} ngày (${u.overdueHours}h)` : `Còn ${u.remainingHours}h`,
              u.requirements.length ? u.requirements.join('; ') : '—',
              u.note ?? '—',
            ],
          }))
        : [{ kind: 'note' as const, cells: ['Không có công việc quá hạn hoặc sắp đến hạn tại thời điểm chụp số liệu.'] }]),
    ];

    const members = insights.memberBreakdown;
    const sum = (pick: (m: (typeof members)[number]) => number) => members.reduce((acc, m) => acc + pick(m), 0);
    const totalAssigned = sum((m) => m.totalAssigned);
    const projectTraceSum = sumTraces(report.snapshot.tasks.filter((t) => !t.cancelled));
    const projectTrace = projectTraceSum.tracedTaskCount ? projectTraceSum : null;
    const memberRows: WorksheetSpec['rows'] = [
      ...this.headerRows('PHÂN BỔ KHỐI LƯỢNG & TIẾN ĐỘ THEO THÀNH VIÊN', report),
      {
        cells: ['STT', 'Thành viên', 'Tổng việc giao', 'Đã duyệt', 'Tỷ lệ hoàn thành (%)', 'Đúng hạn', 'Hoàn thành trễ', 'Chờ duyệt', 'Đang làm', 'Chưa bắt đầu', 'Quá hạn chưa nộp', 'Minh chứng (duyệt/tổng)'],
        kind: 'header',
      },
      ...members.map((m, i) => {
        const trace = this.memberTrace(report, m.assigneeId);
        return {
          kind: 'data' as const,
          cells: [i + 1, memberLabel(m.assigneeId), m.totalAssigned, m.doneCount, m.completionRate, m.approvedOnTimeCount, m.approvedLateCount, m.awaitingReviewCount, m.inProgressCount, m.notStartedCount, m.overdueUnsubmittedCount, evidenceCell(trace)],
        };
      }),
      {
        kind: 'total',
        cells: [
          '',
          'Tổng cộng',
          totalAssigned,
          sum((m) => m.doneCount),
          totalAssigned ? Math.round((sum((m) => m.doneCount) / totalAssigned) * 10000) / 100 : 0,
          sum((m) => m.approvedOnTimeCount),
          sum((m) => m.approvedLateCount),
          sum((m) => m.awaitingReviewCount),
          sum((m) => m.inProgressCount),
          sum((m) => m.notStartedCount),
          sum((m) => m.overdueUnsubmittedCount),
          evidenceCell(projectTrace),
        ],
      },
    ];

    const taskRows: WorksheetSpec['rows'] = [
      ...this.headerRows('TRUY VẾT CHI TIẾT CÔNG VIỆC TRONG SNAPSHOT DỰ ÁN', report),
      {
        cells: ['STT', 'Mã công việc', 'Tên công việc', 'Mức ưu tiên', 'Người phụ trách', 'Trạng thái', 'Ngày tạo (VN)', 'Hạn áp dụng (VN)', 'Lúc nộp (VN)', 'Lúc duyệt (VN)', 'Độ trễ (giờ)', 'Điểm việc (/10)', 'Phân loại hạn', 'Minh chứng (duyệt/tổng)', 'Yêu cầu bổ sung', 'Ghi chú công việc'],
        kind: 'header',
      },
      ...report.snapshot.tasks
        .filter((t) => !t.cancelled)
        .map((t, i) => {
          const ev = evaluateTaskAssessment(t, refMs);
          return {
            kind: 'data' as const,
            cells: [
              i + 1,
              ev.taskId,
              ev.title ?? '—',
              PRIORITY_LABELS_VI[ev.priority] ?? ev.priority,
              memberLabel(t.assigneeId),
              STATUS_LABELS_VI[ev.status] ?? ev.status,
              formatVnDateTime(ev.createdAt),
              formatVnDateTime(ev.effectiveDueAt),
              formatVnDateTime(ev.submittedAt),
              formatVnDateTime(ev.approvedAt),
              ev.lateHours ?? '—',
              ev.taskScore ?? 'Chưa chấm',
              TIMELINESS_LABELS_VI[ev.timelinessLabel] ?? ev.timelinessLabel,
              evidenceCell(t.trace),
              ev.requirements.length ? ev.requirements.join('; ') : '—',
              ev.note ?? '—',
            ],
          };
        }),
    ];

    const comments = this.memberCommentRows(report, insights);
    const commentRows: WorksheetSpec['rows'] = [
      ...this.headerRows('NHẬN XÉT CỦA OWNER THEO TỪNG THÀNH VIÊN', report),
      { cells: ['STT', 'Thành viên', 'Nhận xét', 'Cập nhật lúc (VN)'], kind: 'header' },
      ...(comments.length
        ? comments.map((c, i) => ({
            kind: 'data' as const,
            cells: [i + 1, memberLabel(c.memberId), c.content, formatVnDateTime(c.updatedAt)],
          }))
        : [{ kind: 'note' as const, cells: ['Chưa có nhận xét theo thành viên trong phiên bản báo cáo này.'] }]),
    ];

    sheets.push(
      { name: 'Việc cần xử lý ngay', rows: urgentRows },
      { name: 'Phân bổ thành viên', rows: memberRows },
      { name: 'Nhận xét thành viên', rows: commentRows },
      { name: 'Truy vết công việc', rows: taskRows },
    );
    return sheets;
  }

  private buildPersonalSheets(report: ReportRecord): WorksheetSpec[] {
    const insights = this.personalInsights(report);
    const overviewRows: WorksheetSpec['rows'] = [
      ...this.headerRows('BÁO CÁO ĐÓNG GÓP CÁ NHÂN', report),
      { cells: ['I. THÔNG TIN CÁ NHÂN & KỲ ĐÁNH GIÁ'], kind: 'section' },
      { cells: ['STT', 'Trường thông tin', 'Giá trị'], kind: 'header' },
      ...this.infoPairs(report, true).map(([k, v], i) => ({ cells: [i + 1, k, v], kind: 'data' as const })),
      { cells: [] },
      { cells: ['II. HIỆU SUẤT THỰC THI & KỶ LUẬT HẠN CHÓT'], kind: 'section' },
      { cells: ['STT', 'Chỉ số cá nhân', 'Giá trị', 'Quy tắc tính'], kind: 'header' },
      ...this.personalMetrics(report, insights).map(([k, v, note], i) => ({ cells: [i + 1, k, v, note], kind: 'data' as const })),
    ];
    const qualityNote = this.dataQualityNote(report, true);
    if (qualityNote) overviewRows.push({ cells: [] }, { cells: [qualityNote], kind: 'note' });
    if (report.ownerComment) {
      overviewRows.push(
        { cells: [] },
        { cells: ['III. NHẬN XÉT ĐÁNH GIÁ CỦA OWNER'], kind: 'section' },
        { cells: [report.ownerComment], kind: 'note' },
      );
    }

    const personalTraces = this.taskTraceMap(report);
    const taskRows: WorksheetSpec['rows'] = [
      ...this.headerRows(`TRUY VẾT TỪNG ĐẦU VIỆC — ${memberLabel(report.subjectUserId).toUpperCase()}`, report),
      {
        cells: ['STT', 'Mã công việc', 'Tên công việc', 'Mức ưu tiên', 'Trạng thái', 'Ngày tạo (VN)', 'Hạn áp dụng (VN)', 'Lúc nộp (VN)', 'Lúc duyệt (VN)', 'Độ trễ (giờ)', 'Điểm việc (/10)', 'Mức độ đúng hạn', 'Minh chứng (duyệt/tổng)', 'Yêu cầu bổ sung', 'Ghi chú công việc'],
        kind: 'header',
      },
      ...insights.taskAssessments.map((ev, i) => ({
        kind: 'data' as const,
        cells: [
          i + 1,
          ev.taskId,
          ev.title ?? '—',
          PRIORITY_LABELS_VI[ev.priority] ?? ev.priority,
          STATUS_LABELS_VI[ev.status] ?? ev.status,
          formatVnDateTime(ev.createdAt),
          formatVnDateTime(ev.effectiveDueAt),
          formatVnDateTime(ev.submittedAt),
          formatVnDateTime(ev.approvedAt),
          ev.lateHours ?? '—',
          ev.taskScore ?? 'Chưa chấm',
          TIMELINESS_LABELS_VI[ev.timelinessLabel] ?? ev.timelinessLabel,
          evidenceCell(personalTraces.get(ev.taskId)),
          ev.requirements.length ? ev.requirements.join('; ') : '—',
          ev.note ?? '—',
        ],
      })),
    ];

    return [
      { name: 'Tổng quan cá nhân', rows: overviewRows },
      { name: 'Chi tiết công việc', rows: taskRows },
    ];
  }

  private traceDetail(ev: { requirements: string[]; note: string | null }, trace?: TaskTrace | null): string | undefined {
    const parts: string[] = [];
    if (trace) {
      parts.push(`Minh chứng: ${trace.approvedEvidenceCount}/${trace.evidenceCount} đã duyệt`);
    }
    if (ev.requirements.length) parts.push(`Yêu cầu: ${ev.requirements.join('; ')}`);
    if (ev.note) parts.push(`Ghi chú: ${ev.note}`);
    return parts.length ? parts.join('   ·   ') : undefined;
  }

  private buildProjectPdf(report: ReportRecord, canReadAllDetails: boolean): Buffer {
    const insights = this.projectInsights(report);
    const ov = report.snapshot.overview;
    const s = insights.summary;
    const refMs = this.refMs(report);
    const pdf = new PdfReport(this.documentTitle(report));

    pdf.cover('Báo cáo tổng thể dự án', report.title, [
      `Dự án: ${projectLabel(report)}`,
      `Kỳ báo cáo: ${formatPeriod(report)}`,
      `Phiên bản v${report.version || 1} · ${REPORT_STATUS_VI[report.status] ?? report.status} · Chụp số liệu lúc ${formatVnDateTime(ov.computedAt)}`,
    ]);

    pdf.section('Thông tin chung');
    pdf.infoGrid(this.infoPairs(report, canReadAllDetails));

    pdf.section('Chỉ số tổng hợp');
    pdf.kpis([
      { label: 'Tổng công việc', value: String(ov.total), hint: 'Không tính việc hủy' },
      { label: 'Đã được duyệt', value: String(ov.done), color: PALETTE.green },
      { label: 'Tỷ lệ hoàn thành', value: `${ov.completionRate}%`, hint: 'Done / Tổng việc' },
      { label: 'Tỷ lệ nộp đúng hạn', value: s.onTimeRateAmongScored === null ? '—' : `${s.onTimeRateAmongScored}%`, hint: 'Đúng hạn / Đã duyệt', color: PALETTE.green },
      { label: 'Cần xử lý ngay', value: String(s.urgentActionCount ?? s.overdueUnsubmittedCount), hint: 'Quá hạn + sắp đến hạn', color: PALETTE.red },
    ]);

    pdf.section('Biểu đồ tiến độ dự án');
    pdf.stackedBar('Cơ cấu trạng thái công việc', 'Cơ cấu trạng thái công việc của dự án tại thời điểm chụp số liệu', [
      { label: 'Đã duyệt', value: ov.done, color: PALETTE.green },
      { label: 'Chờ duyệt', value: s.awaitingReviewCount, color: PALETTE.amber },
      { label: 'Đang thực hiện', value: s.inProgressOnlyCount, color: PALETTE.primary },
      { label: 'Chưa bắt đầu', value: s.notStartedCount, color: PALETTE.slate },
    ]);
    pdf.barChart('Chất lượng tiến độ và điểm nghẽn', 'Số công việc theo mức độ đúng hạn và tình trạng cần xử lý (đơn vị: công việc)', [
      { label: 'Hoàn thành đúng hạn', value: s.approvedOnTimeCount, color: PALETTE.green },
      { label: 'Hoàn thành nhưng nộp trễ', value: s.approvedLateCount, color: PALETTE.amber },
      { label: 'Đang chờ Owner duyệt', value: s.awaitingReviewCount, color: PALETTE.primary },
      { label: 'Sắp đến hạn (trong 72 giờ)', value: s.dueSoonCount ?? 0, color: PALETTE.orange },
      { label: 'Quá hạn chưa nộp', value: s.overdueUnsubmittedCount, color: PALETTE.red },
    ]);
    if (canReadAllDetails && insights.memberBreakdown.length) {
      pdf.groupedStacked(
        'Khối lượng và tiến độ theo thành viên',
        'Số công việc của từng thành viên theo trạng thái (đơn vị: công việc)',
        [
          { label: 'Đã duyệt', color: PALETTE.green },
          { label: 'Chờ duyệt', color: PALETTE.amber },
          { label: 'Đang làm', color: PALETTE.primary },
          { label: 'Chưa bắt đầu', color: PALETTE.slate },
        ],
        insights.memberBreakdown.map((m) => ({
          label: memberShort(m.assigneeId),
          values: [m.doneCount, m.awaitingReviewCount, m.inProgressCount, m.notStartedCount],
        })),
      );
    }

    pdf.section('Bảng chỉ số chi tiết');
    pdf.table(
      'Các chỉ số điều phối và tiến độ toàn dự án',
      [
        { header: 'STT', weight: 4, align: 'center' },
        { header: 'Chỉ số', weight: 26 },
        { header: 'Giá trị', weight: 9, align: 'right' },
        { header: 'Giải thích nghiệp vụ', weight: 34 },
      ],
      this.projectMetrics(report, insights).map(([k, v, note], i) => ({ cells: [i + 1, k, v, note] })),
    );

    if (canReadAllDetails) {
      pdf.section('Công việc cần xử lý ngay');
      pdf.table(
        'Công việc quá hạn chưa nộp và sắp đến hạn trong 72 giờ',
        [
          { header: 'STT', weight: 4, align: 'center' },
          { header: 'Công việc', weight: 24 },
          { header: 'Tình trạng', weight: 12 },
          { header: 'Mức ưu tiên', weight: 9 },
          { header: 'Người phụ trách', weight: 14 },
          { header: 'Hạn chót', weight: 11 },
          { header: 'Trễ / Còn lại', weight: 11 },
        ],
        insights.urgentTasks.map((u, i): TableRow => ({
          cells: [
            i + 1,
            `${u.taskId}${u.title ? ` — ${u.title}` : ''}`,
            u.urgencyType === 'OVERDUE' ? 'Quá hạn chưa nộp' : 'Sắp đến hạn',
            PRIORITY_LABELS_VI[u.priority] ?? u.priority,
            memberShort(u.assigneeId),
            formatVnDateTime(u.dueAt),
            u.urgencyType === 'OVERDUE' ? `Trễ ${u.overdueDays} ngày` : `Còn ${u.remainingHours} giờ`,
          ],
          detail: this.traceDetail(u),
        })),
      );

      pdf.section('Phân bổ theo thành viên');
      pdf.table(
        'Khối lượng và tiến độ của từng thành viên',
        [
          { header: 'STT', weight: 4, align: 'center' },
          { header: 'Thành viên', weight: 22 },
          { header: 'Giao', weight: 6, align: 'right' },
          { header: 'Đã duyệt', weight: 7, align: 'right' },
          { header: 'Hoàn thành (%)', weight: 9, align: 'right' },
          { header: 'Đúng hạn', weight: 7, align: 'right' },
          { header: 'Trễ', weight: 6, align: 'right' },
          { header: 'Chờ duyệt', weight: 7, align: 'right' },
          { header: 'Đang làm', weight: 7, align: 'right' },
          { header: 'Quá hạn', weight: 7, align: 'right' },
          { header: 'Minh chứng', weight: 8, align: 'right' },
        ],
        insights.memberBreakdown.map((m, i) => {
          const trace = this.memberTrace(report, m.assigneeId);
          return {
            cells: [i + 1, memberShort(m.assigneeId), m.totalAssigned, m.doneCount, m.completionRate, m.approvedOnTimeCount, m.approvedLateCount, m.awaitingReviewCount, m.inProgressCount, m.overdueUnsubmittedCount, evidenceCell(trace)],
          };
        }),
      );

      const comments = this.memberCommentRows(report, insights);
      if (comments.length) {
        pdf.section('Nhận xét theo thành viên');
        pdf.table(
          'Nhận xét của Owner dành cho từng thành viên',
          [
            { header: 'STT', weight: 4, align: 'center' },
            { header: 'Thành viên', weight: 16 },
            { header: 'Nhận xét', weight: 48 },
            { header: 'Cập nhật', weight: 12 },
          ],
          comments.map((c, i) => ({ cells: [i + 1, memberShort(c.memberId), c.content, formatVnDateTime(c.updatedAt)] })),
        );
      }

      pdf.section('Truy vết công việc');
      pdf.table(
        'Chi tiết từng công việc trong snapshot (dòng phụ: minh chứng, yêu cầu bổ sung và ghi chú)',
        [
          { header: 'STT', weight: 4, align: 'center' },
          { header: 'Công việc', weight: 22 },
          { header: 'Người phụ trách', weight: 13 },
          { header: 'Trạng thái', weight: 11 },
          { header: 'Hạn áp dụng', weight: 11 },
          { header: 'Lúc nộp', weight: 11 },
          { header: 'Trễ (giờ)', weight: 7, align: 'right' },
          { header: 'Điểm', weight: 6, align: 'right' },
          { header: 'Phân loại hạn', weight: 12 },
        ],
        report.snapshot.tasks
          .filter((t) => !t.cancelled)
          .map((t, i): TableRow => {
            const ev = evaluateTaskAssessment(t, refMs);
            return {
              cells: [
                i + 1,
                `${ev.taskId}${ev.title ? ` — ${ev.title}` : ''}`,
                memberShort(t.assigneeId),
                STATUS_LABELS_VI[ev.status] ?? ev.status,
                formatVnDateTime(ev.effectiveDueAt),
                formatVnDateTime(ev.submittedAt),
                ev.lateHours ?? '—',
                ev.taskScore ?? '—',
                TIMELINESS_LABELS_VI[ev.timelinessLabel] ?? ev.timelinessLabel,
              ],
              detail: this.traceDetail(ev, t.trace),
            };
          }),
      );

      if (report.ownerComment) {
        pdf.section('Nhận xét của người lập báo cáo');
        pdf.paragraph(report.ownerComment, { box: true });
      }
    }

    const quality = this.dataQualityNote(report, canReadAllDetails);
    if (quality) pdf.paragraph(quality, { size: 8.5, color: PALETTE.muted });
    pdf.signature(vnDateLine(ov.computedAt), 'Người lập báo cáo', canReadAllDetails ? memberLabel(report.createdBy) : '(Owner dự án)');
    return pdf.finish();
  }

  private buildPersonalPdf(report: ReportRecord): Buffer {
    const insights = this.personalInsights(report);
    const ov = report.snapshot.overview;
    const p = insights.punctuality;
    const personalTraces = this.taskTraceMap(report);
    const pdf = new PdfReport(this.documentTitle(report));

    pdf.cover('Báo cáo đóng góp cá nhân', report.title, [
      `Thành viên: ${memberLabel(report.subjectUserId)}`,
      `Kỳ báo cáo: ${formatPeriod(report)}`,
      `Dự án: ${projectLabel(report)} · Phiên bản v${report.version || 1} · ${REPORT_STATUS_VI[report.status] ?? report.status} · Chụp số liệu lúc ${formatVnDateTime(ov.computedAt)}`,
    ]);

    pdf.section('Thông tin chung');
    pdf.infoGrid(this.infoPairs(report, true));

    pdf.section('Chỉ số tổng hợp');
    pdf.kpis([
      { label: 'Việc được giao', value: String(ov.total) },
      { label: 'Đã hoàn thành', value: String(ov.done), color: PALETTE.green },
      { label: 'Tỷ lệ hoàn thành', value: `${ov.completionRate}%`, hint: 'Done / Được giao' },
      { label: 'Tỷ lệ nộp đúng hạn', value: p.onTimeRate === null ? '—' : `${p.onTimeRate}%`, hint: 'Đúng hạn / Đã duyệt', color: PALETTE.green },
      { label: 'Điểm TB việc đã duyệt', value: ov.approvedTaskAverage === null ? '—' : `${ov.approvedTaskAverage}/10`, hint: 'Chưa là điểm cuối đợt', color: PALETTE.amber },
    ]);

    pdf.section('Biểu đồ đóng góp');
    pdf.stackedBar('Tình trạng công việc được giao', `Tình trạng các công việc của ${memberLabel(report.subjectUserId)} tại thời điểm chụp số liệu`, [
      { label: 'Đã duyệt', value: ov.done, color: PALETTE.green },
      { label: 'Chờ duyệt', value: insights.awaitingReviewCount, color: PALETTE.amber },
      { label: 'Đang thực hiện', value: insights.inProgressOnlyCount, color: PALETTE.primary },
      { label: 'Chưa bắt đầu', value: insights.notStartedCount, color: PALETTE.slate },
    ]);
    pdf.barChart('Kỷ luật hạn chót theo thang điểm công việc', 'Số công việc đã duyệt theo mức đúng hạn/trễ hạn và điểm tương ứng (đơn vị: công việc)', [
      { label: 'Đúng hạn (10 điểm)', value: p.onTimeCount, color: PALETTE.green },
      { label: 'Trễ đến 24 giờ (9 điểm)', value: p.lateUpTo24hCount, color: PALETTE.primary },
      { label: 'Trễ 24–48 giờ (8 điểm)', value: p.late24To48hCount, color: PALETTE.amber },
      { label: 'Trễ 48–72 giờ (7 điểm)', value: p.late48To72hCount, color: PALETTE.orange },
      { label: 'Trễ > 72 giờ (6 điểm)', value: p.lateOver72hCount, color: PALETTE.red },
    ]);
    if (insights.averageProcessingHours !== null || insights.averageReviewWaitHours !== null) {
      pdf.barChart(
        'Thời gian trung bình',
        'Thời gian xử lý (từ lúc tạo đến lúc nộp) và thời gian chờ Owner duyệt (từ lúc nộp đến lúc duyệt), đơn vị: giờ',
        [
          { label: 'Xử lý (tạo đến nộp)', value: insights.averageProcessingHours ?? 0, color: PALETTE.primary },
          { label: 'Chờ duyệt (nộp đến duyệt)', value: insights.averageReviewWaitHours ?? 0, color: PALETTE.slate },
        ],
        { unit: ' giờ' },
      );
    }

    pdf.section('Bảng chỉ số chi tiết');
    pdf.table(
      'Hiệu suất thực thi và kỷ luật hạn chót cá nhân',
      [
        { header: 'STT', weight: 4, align: 'center' },
        { header: 'Chỉ số cá nhân', weight: 26 },
        { header: 'Giá trị', weight: 10, align: 'right' },
        { header: 'Quy tắc tính', weight: 33 },
      ],
      this.personalMetrics(report, insights).map(([k, v, note], i) => ({ cells: [i + 1, k, v, note] })),
    );

    pdf.section('Truy vết từng công việc');
    pdf.table(
      'Chi tiết và điểm từng công việc (dòng phụ: minh chứng, yêu cầu bổ sung và ghi chú)',
      [
        { header: 'STT', weight: 4, align: 'center' },
        { header: 'Công việc', weight: 24 },
        { header: 'Ưu tiên', weight: 8 },
        { header: 'Trạng thái', weight: 11 },
        { header: 'Hạn áp dụng', weight: 11 },
        { header: 'Lúc nộp', weight: 11 },
        { header: 'Trễ (giờ)', weight: 7, align: 'right' },
        { header: 'Điểm', weight: 6, align: 'right' },
        { header: 'Mức độ đúng hạn', weight: 12 },
      ],
      insights.taskAssessments.map((ev, i): TableRow => ({
        cells: [
          i + 1,
          `${ev.taskId}${ev.title ? ` — ${ev.title}` : ''}`,
          PRIORITY_LABELS_VI[ev.priority] ?? ev.priority,
          STATUS_LABELS_VI[ev.status] ?? ev.status,
          formatVnDateTime(ev.effectiveDueAt),
          formatVnDateTime(ev.submittedAt),
          ev.lateHours ?? '—',
          ev.taskScore ?? '—',
          TIMELINESS_LABELS_VI[ev.timelinessLabel] ?? ev.timelinessLabel,
        ],
        detail: this.traceDetail(ev, personalTraces.get(ev.taskId)),
      })),
    );

    if (report.ownerComment) {
      pdf.section('Nhận xét đánh giá của Owner');
      pdf.paragraph(report.ownerComment, { box: true });
    }
    const quality = this.dataQualityNote(report, true);
    if (quality) pdf.paragraph(quality, { size: 8.5, color: PALETTE.muted });
    pdf.signature(vnDateLine(ov.computedAt), 'Người lập báo cáo', memberLabel(report.createdBy));
    return pdf.finish();
  }
}
