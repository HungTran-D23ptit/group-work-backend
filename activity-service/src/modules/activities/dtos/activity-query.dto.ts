import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  ACTIVITY_ENTITY_TYPES,
  ACTIVITY_SOURCES,
  ActivityEntityType,
  ActivitySource,
} from '../../../common/interfaces/activity-event.interface';

export class ActivityQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({ example: 'TASK_RESULT_REVIEWED' })
  @IsOptional()
  @IsString()
  action?: string;

  @ApiPropertyOptional({ enum: ACTIVITY_SOURCES })
  @IsOptional()
  @IsIn(ACTIVITY_SOURCES)
  source?: ActivitySource;

  @ApiPropertyOptional({ enum: ACTIVITY_ENTITY_TYPES })
  @IsOptional()
  @IsIn(ACTIVITY_ENTITY_TYPES)
  entityType?: ActivityEntityType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  entityId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  actorId?: string;

  @ApiPropertyOptional({ example: '2026-11-01T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30T23:59:59.999Z' })
  @IsOptional()
  @IsISO8601()
  to?: string;
}
