import { Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import {
  INTERNAL_TOKEN_HEADER,
  InternalServiceGuard,
} from '../../common/guards/internal-service.guard';
import { KanbanService } from './kanban.service';

@ApiTags('Internal - Kanban')
@ApiHeader({ name: INTERNAL_TOKEN_HEADER, required: true })
@UseGuards(InternalServiceGuard)
@Controller('internal/projects/:projectId/boards')
export class InternalKanbanController {
  constructor(private readonly kanban: KanbanService) {}

  @Post('init')
  @ResponseMessage('Khởi tạo bảng Kanban mặc định thành công')
  @ApiOperation({
    summary: 'Khởi tạo bảng Kanban mặc định cho dự án mới (gọi nội bộ từ workspace-service)',
  })
  initBoard(@Param('projectId') projectId: string) {
    return this.kanban.initBoard(projectId);
  }
}

