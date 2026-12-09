import { isAxiosError } from 'axios';
import { setTimeout } from 'node:timers/promises';

export async function withRetry<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (!isAxiosError(error) || (error.response && error.response.status < 500)) {
      throw error;
    }
    await setTimeout(150);
    return request();
  }
}
