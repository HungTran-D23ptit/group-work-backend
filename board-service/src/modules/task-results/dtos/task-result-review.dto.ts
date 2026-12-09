import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsObject, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { TaskPlacementDto, WhenProvided } from '../../tasks/task.dto';
import { TaskResultDecision } from '../schemas/task-result.schema';

export class TaskResultReviewDto {
  @ApiProperty({ enum: TaskResultDecision })
  @IsEnum(TaskResultDecision)
  decision!: TaskResultDecision;

  @ApiPropertyOptional({
    maxLength: 2000,
    description: 'Required when requesting changes',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;

  @ApiPropertyOptional({ type: TaskPlacementDto, description: 'Destination selected in Kanban' })
  @WhenProvided()
  @IsObject()
  @ValidateNested()
  @Type(() => TaskPlacementDto)
  placement?: TaskPlacementDto;
}
