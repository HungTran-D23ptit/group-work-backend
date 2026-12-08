import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthenticatedUser } from './auth.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class AuthClient {
  constructor(private readonly config: ConfigService) {}

  async verify(token: string): Promise<AuthenticatedUser> {
    const base = this.config.getOrThrow<string>('AUTH_SERVICE_URL').replace(/\/$/, '');
    const timeout = this.config.getOrThrow<number>('AUTH_TIMEOUT_MS');

    // Read-only verification: at most one retry for transport/temporary server errors.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const response = await fetch(`${base}/auth/verify`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          signal: controller.signal,
          redirect: 'error',
        });
        if (response.status === 401 || response.status === 403) {
          throw new UnauthorizedException('Access token is invalid or revoked');
        }
        if ([502, 503, 504].includes(response.status) && attempt === 0) {
          await response.body?.cancel();
          continue;
        }
        if (!response.ok) {
          throw new ServiceUnavailableException('Authentication service could not verify the session');
        }

        const body: unknown = await response.json();
        // Auth's ResponseInterceptor returns { statusCode, message, timestamp, data }.
        if (!isRecord(body) || !isRecord(body.data)) {
          throw new ServiceUnavailableException('Invalid authentication service response');
        }
        const payload = body.data;
        if (payload.valid === false) throw new UnauthorizedException('Access token is invalid');
        if (payload.valid !== true || !isRecord(payload.user)) {
          throw new ServiceUnavailableException('Invalid authentication service response');
        }
        const user = payload.user;
        if (user.tokenType !== 'AccessToken') {
          throw new UnauthorizedException('An access token is required');
        }
        if (typeof user.id !== 'string' || !user.id.trim()) {
          throw new ServiceUnavailableException('Invalid authentication service identity');
        }
        return Object.freeze({ id: user.id });
      } catch (error: unknown) {
        if (error instanceof UnauthorizedException || error instanceof ServiceUnavailableException) throw error;
        if (attempt === 1) throw new ServiceUnavailableException('Authentication service is unavailable');
      } finally {
        clearTimeout(timer);
      }
    }
    throw new ServiceUnavailableException('Authentication service is unavailable');
  }
}
