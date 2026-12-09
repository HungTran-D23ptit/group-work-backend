import { HttpService } from '@nestjs/axios';
import {
  GatewayTimeoutException,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isAxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';
import { withRetry } from '../http/resilient-request';

export interface WorkProjectTask {
  _id: string;
  title?: string;
  status?: string;
  dueDate?: string | Date | null;
  completedAt?: string | Date | null;
  assigneeId?: string | null;
  assigneeIds?: string[];
  completedByUserId?: string | null;
}

interface InternalTasksResponse {
  data?: WorkProjectTask[];
}

export interface WorkReportSource {
  tasks: Record<string, unknown>[];
  results: Record<string, unknown>[];
  evidences: Record<string, unknown>[] | null;
}

@Injectable()
export class WorkClient {
  private readonly baseUrl: string;
  private readonly internalToken: string;

  constructor(
    private readonly httpService: HttpService,
    @Optional() configService?: ConfigService,
  ) {
    const rawUrl =
      configService?.get<string>('BOARD_SERVICE_URL') ||
      process.env.BOARD_SERVICE_URL ||
      'http://localhost:3002';
    this.baseUrl = rawUrl.replace(/\/+$/, '');
    this.internalToken =
      configService?.get<string>('INTERNAL_SERVICE_TOKEN') ||
      process.env.INTERNAL_SERVICE_TOKEN ||
      'ptit_groupwork_internal_token_2026';
  }

  async getReportSource(projectId: string): Promise<WorkReportSource> {
    const url = `${this.baseUrl}/internal/projects/${encodeURIComponent(projectId)}/report-source`;
    let body: unknown;
    try {
      const response = await withRetry(() =>
        firstValueFrom(this.httpService.get(url, { headers: { 'x-internal-token': this.internalToken } })),
      );
      body = response.data;
    } catch (error) {
      if (isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 504 || error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
          throw new GatewayTimeoutException('Board service timed out');
        }
      }
      throw new ServiceUnavailableException('Board service is unavailable');
    }
    const payload = (body && typeof body === 'object' && 'data' in body ? (body as { data: unknown }).data : body) as
      | Partial<WorkReportSource>
      | null;
    if (!payload || !Array.isArray(payload.tasks) || !Array.isArray(payload.results)) {
      throw new ServiceUnavailableException('Board service returned an invalid report source');
    }
    return {
      tasks: payload.tasks,
      results: payload.results,
      evidences: Array.isArray(payload.evidences) ? payload.evidences : null,
    };
  }

  async getProjectTasks(projectId: string): Promise<WorkProjectTask[]> {
    const url = `${this.baseUrl}/internal/projects/${encodeURIComponent(projectId)}/tasks`;
    try {
      const response = await withRetry(() =>
        firstValueFrom(
          this.httpService.get<InternalTasksResponse | WorkProjectTask[]>(url, {
            headers: {
              'x-internal-token': this.internalToken,
            },
          }),
        ),
      );
      const body = response.data;
      if (Array.isArray(body)) {
        return body;
      }
      if (body && Array.isArray(body.data)) {
        return body.data;
      }
      return [];
    } catch (error) {
      if (isAxiosError(error)) {
        const status = error.response?.status;
        if (
          status === 504 ||
          error.code === 'ECONNABORTED' ||
          error.code === 'ETIMEDOUT'
        ) {
          throw new GatewayTimeoutException('Board service timed out');
        }
      }
      throw new ServiceUnavailableException('Board service is unavailable');
    }
  }
}

