import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { DATE_BASES, DateBasis } from '../../analysis/analysis.calculator';
import {
  REPORT_SNAPSHOT_SCOPES,
  REPORT_TYPES,
  ReportSnapshotScope,
  ReportType,
} from '../schemas/report.schema';

export class CreateReportScopeDto {
  @ApiProperty({ enum: REPORT_SNAPSHOT_SCOPES, example: 'DATE_RANGE' })
  @IsIn(REPORT_SNAPSHOT_SCOPES)
  mode!: ReportSnapshotScope;

  @ApiPropertyOptional({
    example: '2026-11-24',
    description: 'Inclusive start date (YYYY-MM-DD) in Asia/Ho_Chi_Minh when mode is DATE_RANGE',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'fromDate must match YYYY-MM-DD' })
  fromDate?: string;

  @ApiPropertyOptional({
    example: '2026-11-27',
    description: 'Inclusive end date (YYYY-MM-DD) in Asia/Ho_Chi_Minh when mode is DATE_RANGE',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'toDate must match YYYY-MM-DD' })
  toDate?: string;

  @ApiPropertyOptional({
    enum: DATE_BASES,
    example: 'SUBMITTED_AT',
    description: 'Timestamp field used to filter tasks when mode is DATE_RANGE',
  })
  @IsOptional()
  @IsIn(DATE_BASES)
  dateBasis?: DateBasis;

  @ApiPropertyOptional({
    maxLength: 120,
    example: 'Đợt 1 - Giữa kỳ',
    description: 'Optional report-local period label metadata (not linked to external Workspace sprints)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  periodLabel?: string;
}

export class CreateReportDto {
  @ApiProperty({ enum: REPORT_TYPES, example: 'PROJECT' })
  @IsIn(REPORT_TYPES)
  type!: ReportType;

  @ApiProperty({ minLength: 1, maxLength: 160, example: 'Sprint 1 Project Snapshot' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title!: string;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 100,
    example: 'user-1',
    description: 'Required when type is PERSONAL; must be omitted for PROJECT',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  subjectUserId?: string;

  @ApiPropertyOptional({
    type: () => CreateReportScopeDto,
    description: 'Report time scope; defaults to { mode: "ALL" } when omitted',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateReportScopeDto)
  scope?: CreateReportScopeDto;
}
