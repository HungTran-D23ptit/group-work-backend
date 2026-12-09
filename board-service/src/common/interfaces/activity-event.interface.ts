export type ActivitySource = 'WORKSPACE' | 'WORK' | 'ASSESSMENT';

export type ActivityEntityType =
  | 'PROJECT'
  | 'TASK'
  | 'TASK_RESULT'
  | 'REQUIREMENT'
  | 'EVIDENCE'
  | 'DOCUMENT';

export type ActivityMetadataValue = string | number | boolean | null;

export type ActivityMetadata = Record<string, ActivityMetadataValue>;

export type NotificationTargetType = Exclude<ActivityEntityType, 'PROJECT'>;

export interface NotificationTarget {
  type: NotificationTargetType;
  id: string;
  taskId?: string | null;
}

export interface ActivityNotificationRequest {
  recipientIds: string[];
  type: string;
  title: string;
  target: NotificationTarget;
}

export interface ActivityEventPayload {
  eventId: string;
  source: ActivitySource;
  projectId: string;
  actorId: string;
  actorName: string | null;
  action: string;
  entityType: ActivityEntityType;
  entityId: string;
  summary: string;
  metadata: ActivityMetadata;
  occurredAt: string;
  notification?: ActivityNotificationRequest;
}
