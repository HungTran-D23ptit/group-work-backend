import { ApiProperty, OmitType } from '@nestjs/swagger';
import { TaskPriority, TaskStatusGroup, TASK_STATUS_GROUPS } from './task.model';

class TaskViewRowDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  projectId!: string;

  @ApiProperty({ type: String, nullable: true })
  code!: string | null;

  @ApiProperty({ type: String, nullable: true })
  title!: string | null;

  @ApiProperty()
  status!: string;

  @ApiProperty({ type: String, nullable: true })
  columnId!: string | null;

  @ApiProperty({ enum: TaskPriority })
  priority!: TaskPriority;

  @ApiProperty({ type: String, nullable: true })
  assigneeId!: string | null;

  @ApiProperty({ type: [String] })
  assigneeIds!: string[];

  @ApiProperty({ type: [String] })
  labelIds!: string[];

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  startDate!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dueDate!: Date | null;

  @ApiProperty()
  version!: number;
}

export class TaskViewPageMetaDto {
  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  totalPages!: number;
}

class MyTaskRowDto extends TaskViewRowDto {
  @ApiProperty({ enum: [...TASK_STATUS_GROUPS] })
  declare status: TaskStatusGroup;

  @ApiProperty()
  isOverdue!: boolean;
}

class PersonalTaskStatusCountsDto {
  @ApiProperty()
  todo!: number;

  @ApiProperty()
  inProgress!: number;

  @ApiProperty()
  review!: number;

  @ApiProperty()
  done!: number;
}

export class PersonalTaskStatsDto {
  @ApiProperty({ format: 'date-time' })
  generatedAt!: string;

  @ApiProperty()
  totalTasks!: number;

  @ApiProperty({ type: PersonalTaskStatusCountsDto })
  tasksByStatus!: PersonalTaskStatusCountsDto;

  @ApiProperty()
  overdueTasks!: number;

  @ApiProperty({ minimum: 0, maximum: 100 })
  completionRate!: number;
}

export class MyTasksResponseDto {
  @ApiProperty({ type: [MyTaskRowDto] })
  items!: MyTaskRowDto[];

  @ApiProperty({ type: TaskViewPageMetaDto, description: 'Pagination after the requested filters' })
  meta!: TaskViewPageMetaDto;

  @ApiProperty({ type: PersonalTaskStatsDto, description: 'Personal counts for the selected scope before filtering' })
  stats!: PersonalTaskStatsDto;
}

const TIMELINE_SCHEDULE_ISSUES = ['MISSING_START_DATE', 'MISSING_DUE_DATE', 'INVALID_DATE_ORDER'] as const;
export type TimelineScheduleIssue = (typeof TIMELINE_SCHEDULE_ISSUES)[number];

class TimelineTaskRowDto extends OmitType(TaskViewRowDto, ['startDate', 'dueDate'] as const) {
  @ApiProperty({ type: String, format: 'date', nullable: true })
  startDate!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  dueDate!: string | null;

  @ApiProperty({ type: [String], description: 'IDs of current prerequisites in the same project' })
  dependsOnTaskIds!: string[];

  @ApiProperty({ enum: [...TIMELINE_SCHEDULE_ISSUES], isArray: true })
  scheduleIssues!: TimelineScheduleIssue[];
}

class TimelineTaskPageDto {
  @ApiProperty({ type: [TimelineTaskRowDto] })
  items!: TimelineTaskRowDto[];

  @ApiProperty({ type: TaskViewPageMetaDto })
  meta!: TaskViewPageMetaDto;
}

class TimelineRangeDto {
  @ApiProperty({ format: 'date', description: 'First included day in the project view' })
  from!: string;

  @ApiProperty({ format: 'date', description: 'Last included day in the project view' })
  to!: string;

  @ApiProperty({ example: 'Asia/Ho_Chi_Minh' })
  timeZone!: string;
}

export class TaskTimelineResponseDto {
  @ApiProperty()
  projectId!: string;

  @ApiProperty({ type: TimelineRangeDto })
  range!: TimelineRangeDto;

  @ApiProperty({ type: TimelineTaskPageDto, description: 'Tasks with valid dates overlapping the range' })
  scheduled!: TimelineTaskPageDto;

  @ApiProperty({ type: TimelineTaskPageDto, description: 'Separately paginated project tasks with schedule issues' })
  unscheduled!: TimelineTaskPageDto;
}
