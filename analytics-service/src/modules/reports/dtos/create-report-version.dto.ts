import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CreateReportVersionDto {
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 160,
    example: 'Sprint 1 Project Snapshot (v2)',
    description: 'Optional title override for the new DRAFT version; defaults to previous report title',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({
    minimum: 1,
    example: 1,
    description: 'Optional expected latest version in series to guard against concurrent duplicate version creation',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedLatestVersion?: number;
}
