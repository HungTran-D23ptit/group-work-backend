import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = 'analytics:public';
export const PublicRoute = () => SetMetadata(PUBLIC_ROUTE, true);
