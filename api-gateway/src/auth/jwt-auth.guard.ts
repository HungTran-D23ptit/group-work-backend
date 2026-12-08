import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  GatewayTimeoutException,
  ServiceUnavailableException,
  OnModuleDestroy,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { Request } from 'express';
import { firstValueFrom } from 'rxjs';
import * as jwt from 'jsonwebtoken';
import Redis from 'ioredis';

@Injectable()
export class JwtAuthGuard implements CanActivate, OnModuleDestroy {
  private readonly jwtSecret: string;
  private readonly authUrl: string;
  private readonly redis: Redis | null = null;
  private redisReady = false;

  private readonly publicRoutes = [
    { method: 'POST', path: '/api/auth/register' },
    { method: 'POST', path: '/api/auth/signup' },
    { method: 'POST', path: '/api/auth/login' },
    { method: 'GET', path: '/api/auth/refresh' },
    { method: 'POST', path: '/api/auth/forgot-password' },
    { method: 'POST', path: '/api/auth/reset-password' },
    { method: 'GET', path: '/api/projects/invitations/preview' },
    { method: 'GET', path: '/api/health' },
    { method: 'GET', path: '/health' },
    { method: 'GET', path: '/' },
  ];

  constructor(private readonly httpService: HttpService) {
    this.jwtSecret =
      process.env.JWT_SECRET ||
      process.env.ACCESS_TOKEN_SECRET_KEY ||
      'ptit_groupwork_super_secret_jwt_key_2026';
    this.authUrl =
      process.env.AUTH_SERVICE_URL || 'http://localhost:9001';

    const redisUrl = process.env.REDIS_URL;
    const host = process.env.REDIS_HOST || '127.0.0.1';
    const port = parseInt(process.env.REDIS_PORT || '6379', 10);

    try {
      const options = {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        retryStrategy: (times: number) => (times > 3 ? null : Math.min(times * 200, 1000)),
      };

      this.redis = redisUrl
        ? new Redis(redisUrl, options)
        : new Redis({
            host,
            port,
            password: process.env.REDIS_PASSWORD || undefined,
            ...options,
          });

      this.redis.on('ready', () => {
        this.redisReady = true;
      });

      this.redis.on('error', () => {
        this.redisReady = false;
      });

      this.redis.connect().catch(() => {
        this.redisReady = false;
      });
    } catch {
      this.redisReady = false;
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const rawPath = request.originalUrl.split('?')[0];

    if (this.isPublicRoute(request.method, rawPath)) {
      return true;
    }

    const authHeader = request.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException(
        'Yêu cầu cung cấp JWT Access Token để truy cập tài nguyên này',
      );
    }

    const token = authHeader.substring(7).trim();

    try {
      const decoded = jwt.verify(token, this.jwtSecret) as Record<string, any>;

      if (this.redis && this.redisReady) {
        const isRevoked = await this.redis.get(`token-block-list:${token}`);
        if (isRevoked) {
          throw new UnauthorizedException('Phiên đăng nhập này đã bị thu hồi');
        }
      } else {
        await this.verifyWithAuthService(token);
      }

      const userData = decoded.data || decoded;
      request.headers['x-user-id'] =
        userData.id || userData.user_id || userData.sub || '';
      if (userData.email) {
        request.headers['x-user-email'] = userData.email;
      }
      if (userData.name) {
        request.headers['x-user-name'] = encodeURIComponent(userData.name);
      }
      if (userData.permissions) {
        request.headers['x-user-permissions'] =
          typeof userData.permissions === 'string'
            ? userData.permissions
            : JSON.stringify(userData.permissions);
      }

      return true;
    } catch (err: any) {
      if (
        err instanceof UnauthorizedException ||
        err instanceof GatewayTimeoutException ||
        err instanceof ServiceUnavailableException
      ) {
        throw err;
      }
      if (err?.name === 'TokenExpiredError') {
        throw new UnauthorizedException('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại');
      }
      if (err?.name === 'JsonWebTokenError') {
        throw new UnauthorizedException('Mã xác thực JWT không hợp lệ');
      }
      throw new UnauthorizedException('Mã xác thực JWT không hợp lệ hoặc đã hết hạn');
    }
  }

  private async verifyWithAuthService(token: string): Promise<void> {
    const maxAttempts = 2;
    let lastError: any = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const verifyRes = await firstValueFrom(
          this.httpService.get(`${this.authUrl}/auth/verify`, {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 3000,
          }),
        );
        const payloadData = verifyRes.data?.data || verifyRes.data;
        if (!payloadData || !payloadData.valid) {
          throw new UnauthorizedException(
            'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi',
          );
        }
        return;
      } catch (err: any) {
        if (err instanceof UnauthorizedException) {
          throw err;
        }
        if (err?.response && err.response.status === 401) {
          throw new UnauthorizedException(
            err.response.data?.message || 'Phiên đăng nhập đã bị thu hồi',
          );
        }
        lastError = err;
        const isTransient = !err?.response || err.response.status >= 500;
        if (attempt < maxAttempts && isTransient) {
          await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
          continue;
        }
        break;
      }
    }
    if (lastError?.code === 'ECONNABORTED' || lastError?.code === 'ETIMEDOUT') {
      throw new GatewayTimeoutException('Dịch vụ xác thực phản hồi quá thời gian');
    }
    throw new ServiceUnavailableException('Dịch vụ xác thực hiện không khả dụng');
  }

  private isPublicRoute(method: string, path: string): boolean {
    if (path.startsWith('/docs')) {
      return true;
    }
    if (method === 'GET' && path.startsWith('/api/user/avatar/')) {
      return true;
    }

    return this.publicRoutes.some(
      (route) =>
        route.method === method &&
        (route.path === path || `${route.path}/` === path),
    );
  }

  async onModuleDestroy() {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
  }
}
