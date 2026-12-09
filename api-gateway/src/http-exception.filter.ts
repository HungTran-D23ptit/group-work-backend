import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let message = 'Lỗi máy chủ nội bộ';
    let detail: any = undefined;

    if (exception instanceof HttpException) {
      const res = exception.getResponse() as any;
      if (typeof res === 'object' && res !== null) {
        message = Array.isArray(res.message)
          ? res.message.join(', ')
          : res.message || exception.message;
        detail = res.detail || (Array.isArray(res.message) ? res.message : undefined);
      } else {
        message = exception.message;
      }
    }

    if (message === 'Unauthorized') {
      message = 'Vui lòng đăng nhập để tiếp tục';
    } else if (message === 'Forbidden resource' || message === 'Forbidden') {
      message = 'Bạn không có quyền truy cập chức năng này';
    } else if (message === 'Internal server error') {
      message = 'Lỗi máy chủ nội bộ';
    }

    response.status(status).json({
      status,
      success: false,
      message,
      ...(detail !== undefined ? { detail } : {}),
    });
  }
}

