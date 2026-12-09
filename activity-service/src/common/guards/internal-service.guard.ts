import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { timingSafeEqual } from 'crypto';

export const INTERNAL_TOKEN_HEADER = 'x-internal-token';

export function readInternalToken(): string {
  return process.env.INTERNAL_SERVICE_TOKEN || '';
}

@Injectable()
export class InternalServiceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.headers[INTERNAL_TOKEN_HEADER];
    const expected = readInternalToken();

    if (
      !expected ||
      typeof provided !== 'string' ||
      provided.length !== expected.length ||
      !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
    ) {
      throw new UnauthorizedException('Internal service token is invalid');
    }
    return true;
  }
}
