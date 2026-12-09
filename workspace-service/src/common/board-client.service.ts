import { Injectable, Logger } from '@nestjs/common';

export interface BoardTaskSummary {
  _id: string;
  title?: string;
  status?: string;
  dueDate?: string | null;
  assigneeId?: string | null;
  assigneeIds?: string[];
}

const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 150;
const REQUEST_TIMEOUT_MS = 2000;

@Injectable()
export class BoardClientService {
  private readonly logger = new Logger(BoardClientService.name);
  private readonly boardUrl = (
    process.env.BOARD_SERVICE_URL || 'http://localhost:3002'
  ).replace(/\/+$/, '');
  private readonly internalToken =
    process.env.INTERNAL_SERVICE_TOKEN || 'ptit_groupwork_internal_token_2026';

  async initDefaultBoard(
    projectId: string,
    projectName: string,
  ): Promise<'READY' | 'PENDING'> {
    const url = `${this.boardUrl}/internal/projects/${encodeURIComponent(projectId)}/boards/init`;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-internal-token': this.internalToken,
          },
          body: JSON.stringify({
            projectId,
            projectName,
            defaultColumns: ['Backlog', 'To Do', 'In Progress', 'In Review', 'Done'],
          }),
          signal,
        });
        if (response.ok) {
          return 'READY';
        }
        if (response.status >= 500 && attempt < MAX_ATTEMPTS) {
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_DELAY_MS * attempt),
          );
          continue;
        }
        return 'PENDING';
      } catch (error) {
        if (attempt < MAX_ATTEMPTS) {
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_DELAY_MS * attempt),
          );
          continue;
        }
        this.logger.warn(
          `Board initialization deferred (PENDING) for project ${projectId}: ${error instanceof Error ? error.message : String(error)}`,
        );
        return 'PENDING';
      }
    }

    return 'PENDING';
  }

  async getProjectTasks(
    projectId: string,
  ): Promise<{ available: boolean; tasks: BoardTaskSummary[] }> {
    const url = `${this.boardUrl}/internal/projects/${encodeURIComponent(projectId)}/tasks`;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(url, {
          headers: {
            'x-internal-token': this.internalToken,
          },
          signal,
        });
        if (response.ok) {
          const body: { data?: BoardTaskSummary[] } | BoardTaskSummary[] =
            await response.json();
          const tasks = Array.isArray(body)
            ? body
            : Array.isArray(body?.data)
              ? body.data
              : [];
          return { available: true, tasks };
        }
        if (response.status >= 500 && attempt < MAX_ATTEMPTS) {
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_DELAY_MS * attempt),
          );
          continue;
        }
        return { available: false, tasks: [] };
      } catch {
        if (attempt < MAX_ATTEMPTS) {
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_DELAY_MS * attempt),
          );
          continue;
        }
        return { available: false, tasks: [] };
      }
    }

    return { available: false, tasks: [] };
  }
}

