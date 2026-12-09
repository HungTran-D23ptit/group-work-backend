import { SetMetadata, applyDecorators } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { PERMISSIONS_DECORATOR_KEY } from 'src/modules/role/constants/role.constants';

export const RequirePermissions = (...permissions: string[]) => {
    return applyDecorators(
        SetMetadata(PERMISSIONS_DECORATOR_KEY, permissions),
        ApiBearerAuth('accessToken'),
    );
};

