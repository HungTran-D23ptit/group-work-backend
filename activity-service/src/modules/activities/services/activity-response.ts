import { ActivityDocument, ActivityEntity } from '../schemas/activity.schema';

export type ActivityResponse = ActivityEntity & { id: string };

export function toActivityResponse(activity: ActivityDocument): ActivityResponse {
  return {
    id: activity.id,
    eventId: activity.eventId,
    source: activity.source,
    projectId: activity.projectId,
    actorId: activity.actorId,
    actorName: activity.actorName,
    action: activity.action,
    entityType: activity.entityType,
    entityId: activity.entityId,
    summary: activity.summary,
    metadata: activity.metadata,
    occurredAt: activity.occurredAt,
    recordedAt: activity.recordedAt,
  };
}
