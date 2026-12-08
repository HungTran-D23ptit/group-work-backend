import {
  GatewayTimeoutException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

export interface VerifiedUser {
  id: string;
  email: string;
  name: string;
}

interface AuthVerifyPayload {
  valid?: boolean;
  user?: {
    id?: string;
    email?: string;
    name?: string;
    firstName?: string;
    lastName?: string;
  };
}

const MAX_VERIFY_ATTEMPTS = 2;
const RETRY_DELAY_MS = 150;
const VERIFY_TIMEOUT_MS = 1500;

@Injectable()
export class AuthClientService {
  private readonly authUrl = (
    process.env.AUTH_SERVICE_URL || 'http://localhost:9001'
  ).replace(/\/+$/, '');

  async verifyBearerToken(
    authorization: string | undefined,
  ): Promise<VerifiedUser> {
    if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
      throw new UnauthorizedException('Vui lòng đăng nhập để tiếp tục');
    }

    let payload: AuthVerifyPayload | null = null;
    let timedOut = false;

    for (let attempt = 1; attempt <= MAX_VERIFY_ATTEMPTS; attempt += 1) {
      const signal = AbortSignal.timeout(VERIFY_TIMEOUT_MS);
      timedOut = false;
      try {
        const response = await fetch(`${this.authUrl}/auth/verify`, {
          headers: { authorization },
          redirect: 'error',
          signal,
        });
        if (response.status === 401) {
          throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
        }
        if (response.status >= 500 && attempt < MAX_VERIFY_ATTEMPTS) {
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_DELAY_MS * attempt),
          );
          continue;
        }
        if (!response.ok) {
          throw new ServiceUnavailableException('Dịch vụ xác thực hiện không khả dụng');
        }
        const body: AuthVerifyPayload & { data?: AuthVerifyPayload } =
          await response.json();
        payload = body?.data ?? body;
        break;
      } catch (error) {
        if (error instanceof HttpException) {
          throw error;
        }
        timedOut = signal.aborted;
        if (attempt < MAX_VERIFY_ATTEMPTS) {
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_DELAY_MS * attempt),
          );
          continue;
        }
      }
    }

    if (!payload) {
      if (timedOut) {
        throw new GatewayTimeoutException('Dịch vụ xác thực phản hồi quá thời gian quy định');
      }
      throw new ServiceUnavailableException('Dịch vụ xác thực hiện không khả dụng');
    }

    const user = payload.user;
    if (payload.valid !== true || !user || typeof user.id !== 'string' || !user.id) {
      throw new ServiceUnavailableException(
        'Phản hồi xác thực từ hệ thống không hợp lệ',
      );
    }

    const resolvedName =
      user.name ||
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
      (user.email ? user.email.split('@')[0] : 'User');

    return {
      id: user.id,
      email: (user.email || '').toLowerCase().trim(),
      name: resolvedName,
    };
  }
}

