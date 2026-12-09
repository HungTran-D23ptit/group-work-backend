import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../decorators/auth-user.decorator';
import { ResponseMessage } from '../decorators/response-message.decorator';
import { AuthenticatedUser } from './auth.types';

@ApiTags('Authentication')
@ApiBearerAuth()
@Controller('analytics/session')
export class SessionController {
  @Get()
  @ResponseMessage('Lấy thông tin phiên phân tích thành công')
  @ApiOperation({ summary: 'Verify the current session through Auth (not project permissions)' })
  getSession(@AuthUser() user: AuthenticatedUser): AuthenticatedUser {
    return { id: user.id };
  }
}
