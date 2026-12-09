import { Controller, Get, Headers, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiGatewayTimeoutResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { MyTasksDto } from './task.dto';
import { TaskQueryService } from './task-query.service';
import { MyTasksResponseDto } from './task-view.dto';

@ApiTags('Work - My Tasks')
@ApiBearerAuth()
@Controller('work/my-tasks')
export class MyTasksController {
  constructor(private readonly tasks: TaskQueryService) {}

  @Get()
  @ResponseMessage('Lấy danh sách công việc được giao cho bạn thành công')
  @ApiOperation({
    summary: 'List tasks assigned to the current user across accessible projects',
    description: 'Optionally limit scope to one workspace. Sort by due date with undated tasks last.',
  })
  @ApiOkResponse({ type: MyTasksResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid filter or date range' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
  @ApiServiceUnavailableResponse({ description: 'A required service is unavailable' })
  @ApiGatewayTimeoutResponse({ description: 'A required service timed out' })
  list(@Query() query: MyTasksDto, @Headers('authorization') authorization?: string) {
    return this.tasks.myTasks(query, authorization);
  }
}
