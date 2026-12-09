import {
  GatewayTimeoutException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AxiosError } from 'axios';

export interface RetryPolicy {
  attempts: number;
  delayMs: number;
}

export const DEFAULT_RETRY_POLICY: Readonly<RetryPolicy> = {
  attempts: 2,
  delayMs: 150,
};

export function isAxiosError(error: unknown): error is AxiosError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'isAxiosError' in error &&
    error.isAxiosError === true
  );
}

export function isTransientError(error: unknown): boolean {
  if (!isAxiosError(error)) {
    return false;
  }
  return !error.response || error.response.status >= 500;
}

export function isTimeoutError(error: unknown): boolean {
  return (
    isAxiosError(error) &&
    (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT')
  );
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  policy: Readonly<RetryPolicy> = DEFAULT_RETRY_POLICY,
  shouldRetry: (error: unknown) => boolean = isTransientError,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= policy.attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error: unknown) {
      lastError = error;
      if (attempt === policy.attempts || !shouldRetry(error)) {
        break;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, policy.delayMs * attempt),
      );
    }
  }
  throw lastError;
}

export function toInfrastructureException(
  error: unknown,
  serviceName: string,
): HttpException {
  if (isTimeoutError(error)) {
    return new GatewayTimeoutException(`${serviceName} timed out`);
  }
  return new ServiceUnavailableException(`${serviceName} is unavailable`);
}
