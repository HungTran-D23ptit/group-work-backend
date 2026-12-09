import { ApiProperty } from '@nestjs/swagger';

export class TaskStatusCounts {
  @ApiProperty()
  todo!: number;

  @ApiProperty()
  inProgress!: number;

  @ApiProperty()
  review!: number;

  @ApiProperty({ description: 'Tasks with status DONE or COMPLETED' })
  done!: number;
}

class TaskDeadlineSummary {
  @ApiProperty()
  taskId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ format: 'date-time' })
  dueDate!: string;

  @ApiProperty({ type: [String] })
  assigneeIds!: string[];
}

export class OverdueTaskSummary extends TaskDeadlineSummary {
  @ApiProperty({ enum: ['TODO', 'IN_PROGRESS', 'REVIEW'] })
  status!: 'TODO' | 'IN_PROGRESS' | 'REVIEW';

  @ApiProperty({ description: 'Elapsed 24-hour periods rounded up' })
  daysOverdue!: number;
}

export class CompletedLateTaskSummary extends TaskDeadlineSummary {
  @ApiProperty({ format: 'date-time' })
  completedAt!: string;

  @ApiProperty({ description: 'Elapsed 24-hour periods rounded up' })
  daysLate!: number;
}

class OverdueTaskStats {
  @ApiProperty()
  count!: number;

  @ApiProperty({ type: [OverdueTaskSummary] })
  tasks!: OverdueTaskSummary[];
}

class CompletedLateTaskStats {
  @ApiProperty()
  count!: number;

  @ApiProperty({ type: [CompletedLateTaskSummary] })
  tasks!: CompletedLateTaskSummary[];
}

export class MemberTaskStats {
  @ApiProperty()
  userId!: string;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  done!: number;

  @ApiProperty()
  overdue!: number;

  @ApiProperty()
  completedLate!: number;
}

export class DashboardStats {
  @ApiProperty()
  projectId!: string;

  @ApiProperty({ format: 'date-time' })
  generatedAt!: string;

  @ApiProperty()
  totalTasks!: number;

  @ApiProperty()
  tasksByStatus!: TaskStatusCounts;

  @ApiProperty()
  overdueTasks!: OverdueTaskStats;

  @ApiProperty()
  completedLateTasks!: CompletedLateTaskStats;

  @ApiProperty({ minimum: 0, maximum: 100 })
  completionRate!: number;

  @ApiProperty({ type: [MemberTaskStats], description: 'Per-user statistics for project Owners. Other members receive an empty array.' })
  tasksByMember!: MemberTaskStats[];
}
