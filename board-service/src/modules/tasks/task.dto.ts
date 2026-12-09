import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  IsObject,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { TASK_STATUS_GROUPS, TaskPriority, TaskStatusGroup } from './task.model';

export const Trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
export const WhenProvided = () => ValidateIf((_object, value) => value !== undefined);

export class CreateTaskDto {
  @ApiProperty({ maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @WhenProvided()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @ApiPropertyOptional({ enum: TaskPriority, default: TaskPriority.MEDIUM })
  @WhenProvided()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @ApiProperty({ example: '2026-11-30' })
  @IsString()
  startDate!: string;

  @ApiProperty({ example: '2026-12-05' })
  @IsString()
  dueDate!: string;

  @ApiPropertyOptional({ maxLength: 128, description: 'Defaults to the task creator' })
  @Trim()
  @WhenProvided()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  assigneeId?: string;
}

export class TaskVersionDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  version!: number;
}

export class KanbanTargetDto {
  @ApiProperty()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  targetColumnId!: string;

  @ApiProperty({ type: String, nullable: true, description: 'ID of the next card, or null to append' })
  @ValidateIf((_object, value) => value !== null)
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  beforeTaskId!: string | null;
}

export class TaskPlacementDto extends IntersectionType(TaskVersionDto, KanbanTargetDto) {}

export class DeleteTaskQueryDto extends TaskVersionDto {
  @Transform(({ value }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value,
  )
  declare version: number;
}

export class UpdateTaskDto extends TaskVersionDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @WhenProvided()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @WhenProvided()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @ApiPropertyOptional({ enum: TaskPriority })
  @WhenProvided()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @WhenProvided()
  @IsString()
  startDate?: string;
}

export class AssignTaskDto extends TaskVersionDto {
  @ApiProperty()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  assigneeId!: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @WhenProvided()
  @Trim()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class ReopenTaskDto extends TaskVersionDto {
  @ApiProperty({ maxLength: 1000 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason!: string;

  @ApiPropertyOptional({ type: KanbanTargetDto })
  @WhenProvided()
  @IsObject()
  @ValidateNested()
  @Type(() => KanbanTargetDto)
  placement?: KanbanTargetDto;
}

export class TaskPageDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @WhenProvided()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @WhenProvided()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class TaskCalendarDto extends TaskPageDto {
  @ApiProperty({ example: '2026-11-30' })
  @IsString()
  from!: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsString()
  to!: string;
}

export class TaskTimelineDto extends TaskPageDto {
  @ApiPropertyOptional({ enum: ['week', 'month'] })
  @WhenProvided()
  @IsIn(['week', 'month'])
  view?: 'week' | 'month';

  @ApiPropertyOptional({ format: 'date', example: '2026-12-02' })
  @WhenProvided()
  @IsString()
  anchor?: string;

  @ApiPropertyOptional({ format: 'date', example: '2026-12-01' })
  @WhenProvided()
  @IsString()
  from?: string;

  @ApiPropertyOptional({ format: 'date', example: '2026-12-31' })
  @WhenProvided()
  @IsString()
  to?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @WhenProvided()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  unscheduledPage?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @WhenProvided()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  unscheduledLimit?: number;
}

export const TASK_LIST_FIELDS = ['dueDate', 'priority', 'status', 'assignee'] as const;
export type TaskListField = (typeof TASK_LIST_FIELDS)[number];
const TASK_LIST_GROUPS = ['none', ...TASK_LIST_FIELDS] as const;

const QueryList = () => Transform(({ value }) => {
  if (typeof value === 'string') return [value.trim()];
  if (Array.isArray(value)) {
    return value.map((entry) => typeof entry === 'string' ? entry.trim() : entry);
  }
  return value;
});

export class TaskSearchDto extends TaskPageDto {
  @ApiPropertyOptional({ description: 'Substring of the task code or title', maxLength: 200 })
  @WhenProvided()
  @Trim()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ type: [String], description: 'Repeat this query key for multiple labels' })
  @WhenProvided()
  @QueryList()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(128, { each: true })
  labelId?: string[];

  @ApiPropertyOptional({ enum: [...TASK_STATUS_GROUPS], isArray: true, description: 'Repeat this query key for multiple statuses' })
  @WhenProvided()
  @QueryList()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsIn(TASK_STATUS_GROUPS, { each: true })
  status?: TaskStatusGroup[];

  @ApiPropertyOptional({ format: 'date', example: '2026-12-01' })
  @WhenProvided()
  @IsString()
  dueFrom?: string;

  @ApiPropertyOptional({ format: 'date', example: '2026-12-31' })
  @WhenProvided()
  @IsString()
  dueTo?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @WhenProvided()
  @IsIn(['asc', 'desc'])
  sortDir?: 'asc' | 'desc';
}

export class TaskFilterDto extends TaskSearchDto {
  @ApiPropertyOptional({ type: [String], description: 'Repeat this query key for multiple assignees' })
  @WhenProvided()
  @QueryList()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(128, { each: true })
  assigneeId?: string[];

  @ApiPropertyOptional({ enum: ['list'] })
  @WhenProvided()
  @IsIn(['list'])
  view?: 'list';

  @ApiPropertyOptional({ enum: [...TASK_LIST_FIELDS], default: 'dueDate' })
  @WhenProvided()
  @IsIn(TASK_LIST_FIELDS)
  sortBy?: TaskListField;

  @ApiPropertyOptional({ enum: [...TASK_LIST_GROUPS], default: 'none' })
  @WhenProvided()
  @IsIn(TASK_LIST_GROUPS)
  groupBy?: (typeof TASK_LIST_GROUPS)[number];
}

export class ProjectMyTasksDto extends TaskSearchDto {
  @ApiPropertyOptional({ enum: TaskPriority, isArray: true, description: 'Repeat this query key for multiple priorities' })
  @WhenProvided()
  @QueryList()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsEnum(TaskPriority, { each: true })
  priority?: TaskPriority[];

  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'Filter by whether a task is currently overdue' })
  @WhenProvided()
  @IsIn(['true', 'false'])
  overdue?: 'true' | 'false';
}

export class MyTasksDto extends ProjectMyTasksDto {
  @ApiPropertyOptional({ description: 'Limit the results to accessible projects in this workspace' })
  @WhenProvided()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  workspaceId?: string;
}
