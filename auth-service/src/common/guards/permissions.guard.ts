import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PUBLIC_ROUTE_KEY } from 'src/common/constants/request.constant';
import { PERMISSION, PERMISSIONS_DECORATOR_KEY } from 'src/modules/role/constants/role.constants';

@Injectable()
export class PermissionsGuard implements CanActivate {
    constructor(private readonly reflector: Reflector) {}

    canActivate(context: ExecutionContext): boolean {
        const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);

        if (isPublic) {
            return true;
        }

        const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
            PERMISSIONS_DECORATOR_KEY,
            [context.getHandler(), context.getClass()],
        );

        if (!requiredPermissions || requiredPermissions.length === 0) {
            return true;
        }

        const request = context.switchToHttp().getRequest();
        const user = request.user;

        if (!user) {
            throw new ForbiddenException('Bạn không có quyền truy cập chức năng này');
        }

        const userPermissions: string[] = user.permissions || [];

        if (userPermissions.includes(PERMISSION.SUPER_ADMIN)) {
            return true;
        }

        const hasPermission = requiredPermissions.some((code) => userPermissions.includes(code));

        if (!hasPermission) {
            throw new ForbiddenException('Bạn không có quyền truy cập chức năng này');
        }

        return true;
    }
}

