import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import {
  NOTIFICATION_TARGET_TYPES,
  NotificationTargetType,
} from '../../../common/interfaces/activity-event.interface';

export class NotificationTargetDto {
  @ApiProperty({ enum: NOTIFICATION_TARGET_TYPES })
  @IsIn(NOTIFICATION_TARGET_TYPES)
  type!: NotificationTargetType;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  id!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  taskId?: string | null;
}
