import { SetMetadata } from '@nestjs/common';
import {
  ActivityEntityType,
  ActivityMetadata,
  ActivityNotificationRequest,
} from '../interfaces/activity-event.interface';

export const ACTIVITY_LOG_KEY = 'activity_log_definition';

export interface ActivityLogContext<TResponse> {
  params: Readonly<Record<string, string>>;
  actorId: string;
  response: TResponse;
}

export interface ActivityLogDefinition<TResponse> {
  action: string;
  entityType: ActivityEntityType;
  entityId: (context: ActivityLogContext<TResponse>) => string;
  summary: (context: ActivityLogContext<TResponse>) => string;
  metadata?: (context: ActivityLogContext<TResponse>) => ActivityMetadata;
  notify?: (
    context: ActivityLogContext<TResponse>,
  ) => ActivityNotificationRequest | null;
}

export const LogActivity = <TResponse>(
  definition: ActivityLogDefinition<TResponse>,
) => SetMetadata(ACTIVITY_LOG_KEY, definition);
