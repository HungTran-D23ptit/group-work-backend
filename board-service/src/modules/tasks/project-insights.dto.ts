import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, Max, Min } from 'class-validator';
import { ProjectRole } from '../../common/access/project-access.types';
import { TaskPageDto, WhenProvided } from './task.dto';
import { TaskViewPageMetaDto } from './task-view.dto';

export const TASK_ALERT_TYPES = ['OVERDUE', 'DUE_SOON', 'COMPLETED_LATE', 'BLOCKED'] as const;
export const PROJECT_ALERT_TYPES = [...TASK_ALERT_TYPES, 'REQUIREMENT_WITHOUT_TASK'] as const;
export type ProjectAlertType = (typeof PROJECT_ALERT_TYPES)[number];

export class ProjectAlertsQueryDto extends TaskPageDto {
  @ApiPropertyOptional({ enum: PROJECT_ALERT_TYPES })
  @WhenProvided()
  @IsIn(PROJECT_ALERT_TYPES)
  type?: ProjectAlertType;

  @ApiPropertyOptional({ minimum: 1, maximum: 30, default: 3 })
  @WhenProvided()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  dueSoonDays?: number;
}

export class ProjectAlertDto {
  @ApiProperty({ enum: PROJECT_ALERT_TYPES })
  type!: ProjectAlertType;

  @ApiPropertyOptional()
  taskId?: string;

  @ApiPropertyOptional()
  requirementId?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  code?: string | null;

  @ApiProperty({ type: String, nullable: true })
  title!: string | null;

  @ApiPropertyOptional()
  status?: string;

  @ApiPropertyOptional({ type: [String] })
  assigneeIds?: string[];

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  dueDate?: string | null;

  @ApiPropertyOptional({ format: 'date-time' })
  completedAt?: string;

  @ApiPropertyOptional({ type: [String] })
  blockedByTaskIds?: string[];

  @ApiPropertyOptional()
  unresolvedDependencyCount?: number;
}

export class ProjectAlertsDto {
  @ApiProperty()
  projectId!: string;

  @ApiProperty({ format: 'date-time' })
  generatedAt!: string;

  @ApiProperty({ format: 'date', description: 'Last calendar day included in the due-soon window in Asia/Ho_Chi_Minh' })
  dueSoonThrough!: string;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'integer' }, description: 'Counts by alert type within the caller’s read scope' })
  counts!: Partial<Record<ProjectAlertType, number>>;

  @ApiProperty({ type: [ProjectAlertDto] })
  items!: ProjectAlertDto[];

  @ApiProperty({ type: TaskViewPageMetaDto })
  meta!: TaskViewPageMetaDto;
}

class MemberProgressDto {
  @ApiProperty()
  userId!: string;

  @ApiProperty()
  totalTasks!: number;

  @ApiProperty()
  todo!: number;

  @ApiProperty()
  inProgress!: number;

  @ApiProperty()
  review!: number;

  @ApiProperty()
  done!: number;

  @ApiProperty()
  openTasks!: number;

  @ApiProperty()
  overdueTasks!: number;

  @ApiProperty({ minimum: 0, maximum: 100 })
  completionRate!: number;
}

class TeamMemberProgressDto extends MemberProgressDto {
  @ApiProperty({ enum: ProjectRole })
  role!: ProjectRole;
}

class ProgressDto {
  @ApiProperty()
  projectId!: string;

  @ApiProperty({ format: 'date-time' })
  generatedAt!: string;
}

export class TeamProgressDto extends ProgressDto {
  @ApiProperty({ type: [TeamMemberProgressDto] })
  members!: TeamMemberProgressDto[];

  @ApiProperty()
  unassignedTaskCount!: number;
}

export class PersonalProgressDto extends ProgressDto {
  @ApiProperty({ type: MemberProgressDto })
  member!: MemberProgressDto;
}
