import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import {
  AccessRequest,
  AuthenticatedUser,
} from '../access/project-access.types';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<Request & AccessRequest>();
    if (!request.currentUser) {
      throw new UnauthorizedException('Authenticated user is missing');
    }
    return request.currentUser;
  },
);
