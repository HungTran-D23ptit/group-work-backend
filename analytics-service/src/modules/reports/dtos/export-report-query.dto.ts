import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export const REPORT_EXPORT_FORMATS = ['xlsx', 'pdf'] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];

export class ExportReportQueryDto {
  @ApiPropertyOptional({
    enum: REPORT_EXPORT_FORMATS,
    default: 'xlsx',
    description: 'Định dạng tệp xuất ra: xlsx (Excel) hoặc pdf',
  })
  @IsOptional()
  @IsIn(REPORT_EXPORT_FORMATS)
  format: ReportExportFormat = 'xlsx';
}
