import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { ActivityEventPayload } from '../interfaces/activity-event.interface';
import { withRetry } from '../http/resilient-request';
import { INTERNAL_TOKEN_HEADER, readInternalToken } from '../guards/internal-service.guard';

export interface InternalNotificationPayload {
  sourceEventId: string;
  projectId: string;
  recipientIds: string[];
  type: string;
  title: string;
  body?: string;
  actorId?: string;
  target: {
    type: 'TASK' | 'TASK_RESULT' | 'REQUIREMENT' | 'EVIDENCE' | 'DOCUMENT';
    id: string;
    taskId?: string | null;
  };
}

@Injectable()
export class ActivityClient {
  private readonly baseUrl = (
    process.env.ACTIVITY_SERVICE_URL || 'http://localhost:3003'
  ).replace(/\/+$/, '');

  constructor(private readonly httpService: HttpService) {}

  async send(event: ActivityEventPayload): Promise<void> {
    await withRetry(() =>
      firstValueFrom(
        this.httpService.post(`${this.baseUrl}/internal/activities`, event, {
          headers: { [INTERNAL_TOKEN_HEADER]: readInternalToken() },
          timeout: 3000,
        }),
      ),
    );
  }

  async sendNotification(payload: InternalNotificationPayload): Promise<void> {
    await withRetry(() =>
      firstValueFrom(
        this.httpService.post(`${this.baseUrl}/internal/notifications`, payload, {
          headers: { [INTERNAL_TOKEN_HEADER]: readInternalToken() },
          timeout: 3000,
        }),
      ),
    );
  }
}
