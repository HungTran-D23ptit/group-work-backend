import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { AccessRequest } from '../access/project-access.types';

@Injectable()
export class AuthenticatedUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & AccessRequest>();
    const userId = request.headers['x-user-id'];
    const authorization = request.headers.authorization;
    if (typeof userId !== 'string' || userId.length === 0 || !authorization) {
      throw new UnauthorizedException(
        'Authenticated user information is required',
      );
    }
    request.currentUser = { userId, authorization };
    return true;
  }
}
