import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  ACTIVITY_ENTITY_TYPES,
  ACTIVITY_SOURCES,
  ActivityEntityType,
  ActivityMetadata,
  ActivitySource,
  toMetadata,
} from '../../../common/interfaces/activity-event.interface';
import { NotificationTargetDto } from '../../notifications/dtos/notification-target.dto';

export class ActivityNotificationDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsString({ each: true })
  recipientIds!: string[];

  @ApiProperty({ example: 'TASK_RESULT_REVIEWED' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  type!: string;

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ type: NotificationTargetDto })
  @ValidateNested()
  @Type(() => NotificationTargetDto)
  target!: NotificationTargetDto;
}

export class ActivityEventDto {
  @ApiProperty({ description: 'Idempotency key chosen by the producer' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  eventId!: string;

  @ApiProperty({ enum: ACTIVITY_SOURCES })
  @IsIn(ACTIVITY_SOURCES)
  source!: ActivitySource;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  projectId!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  actorId!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  actorName?: string | null;

  @ApiProperty({ example: 'TASK_RESULT_SUBMITTED' })
  @Matches(/^[A-Z][A-Z0-9_]{2,59}$/, {
    message: 'action must be UPPER_SNAKE_CASE',
  })
  action!: string;

  @ApiProperty({ enum: ACTIVITY_ENTITY_TYPES })
  @IsIn(ACTIVITY_ENTITY_TYPES)
  entityType!: ActivityEntityType;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  entityId!: string;

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  summary!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] },
  })
  @IsOptional()
  @Transform(({ value }) => toMetadata(value))
  @IsObject()
  metadata?: ActivityMetadata;

  @ApiProperty({ example: '2026-11-26T08:00:00.000Z' })
  @IsISO8601()
  occurredAt!: string;

  @ApiPropertyOptional({ type: ActivityNotificationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ActivityNotificationDto)
  notification?: ActivityNotificationDto;
}
