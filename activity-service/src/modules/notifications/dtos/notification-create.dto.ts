import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { NotificationTargetDto } from './notification-target.dto';

export class NotificationCreateDto {
  @ApiProperty({ description: 'Idempotency key shared by all recipients' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  sourceEventId!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  projectId!: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsString({ each: true })
  recipientIds!: string[];

  @ApiProperty({ example: 'TASK_DUE_SOON' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  type!: string;

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  body?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  actorId?: string;

  @ApiProperty({ type: NotificationTargetDto })
  @ValidateNested()
  @Type(() => NotificationTargetDto)
  target!: NotificationTargetDto;
}
