import { SetMetadata } from '@nestjs/common';

export const ACTIVE_PROJECT_KEY = 'active_project';

export const RequireActiveProject = () => SetMetadata(ACTIVE_PROJECT_KEY, true);
