import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { NotificationTargetType } from '../interfaces/activity-event.interface';
import {
  INTERNAL_TOKEN_HEADER,
  readInternalToken,
} from '../guards/internal-service.guard';
import {
  isAxiosError,
  toInfrastructureException,
  withRetry,
} from '../http/resilient-request';

export interface WorkObjectReference {
  type: NotificationTargetType;
  id: string;
  projectId: string;
  title: string | null;
  taskId: string | null;
}

@Injectable()
export class WorkClient {
  private readonly baseUrl = (
    process.env.WORK_SERVICE_URL ||
    process.env.BOARD_SERVICE_URL ||
    'http://localhost:3002'
  ).replace(/\/+$/, '');

  constructor(private readonly httpService: HttpService) {}

  async findObject(
    projectId: string,
    type: NotificationTargetType,
    objectId: string,
  ): Promise<WorkObjectReference | null> {
    const url = `${this.baseUrl}/internal/projects/${encodeURIComponent(
      projectId,
    )}/objects/${type}/${encodeURIComponent(objectId)}`;
    try {
      const response = await withRetry(() =>
        firstValueFrom(
          this.httpService.get<
            WorkObjectReference | { data?: WorkObjectReference }
          >(url, {
            headers: { [INTERNAL_TOKEN_HEADER]: readInternalToken() },
            timeout: 3000,
          }),
        ),
      );
      const body = response.data;
      return body && typeof body === 'object' && 'data' in body && body.data
        ? body.data
        : (body as WorkObjectReference);
    } catch (error: unknown) {
      if (isAxiosError(error) && error.response?.status === 404) {
        return null;
      }
      throw toInfrastructureException(error, 'Work service');
    }
  }
}
