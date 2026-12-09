import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsIn, IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';
import { Trim, WhenProvided } from '../tasks/task.dto';
import { TASK_STATUS_GROUPS, TaskStatusGroup } from '../tasks/task.model';

export const MAX_KANBAN_COLUMNS = 50;

export class BoardVersionDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  boardVersion!: number;
}

export class DeleteColumnQueryDto extends BoardVersionDto {
  @Type(() => Number)
  declare boardVersion: number;
}

export class RenameColumnDto extends BoardVersionDto {
  @ApiProperty({ maxLength: 100 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;
}

export class CreateColumnDto extends RenameColumnDto {
  @ApiProperty({ enum: [...TASK_STATUS_GROUPS] })
  @IsIn(TASK_STATUS_GROUPS)
  statusGroup!: TaskStatusGroup;
}

export class ReorderColumnsDto extends BoardVersionDto {
  @ApiProperty({ type: [String], maxItems: MAX_KANBAN_COLUMNS })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(MAX_KANBAN_COLUMNS)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(128, { each: true })
  columnIds!: string[];
}

export class KanbanQueryDto {
  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 100 })
  @WhenProvided()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  cardsPerColumn?: number;
}

export class KanbanColumnTasksQueryDto {
  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 100 })
  @WhenProvided()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ maxLength: 1024 })
  @WhenProvided()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  cursor?: string;
}
