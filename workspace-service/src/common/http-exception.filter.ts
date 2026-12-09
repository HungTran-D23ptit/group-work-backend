import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

function translateErrorMessage(msg: string): string {
  if (!msg || typeof msg !== 'string') return 'Đã xảy ra lỗi không xác định';
  if (msg.includes('must be an email')) return 'Email không đúng định dạng';
  if (msg.includes('should not be empty')) return 'Vui lòng không để trống trường bắt buộc';
  if (msg.includes('should not exist')) return 'Yêu cầu chứa trường dữ liệu không được phép';
  if (msg.includes('must be longer than or equal to')) {
    const match = msg.match(/must be longer than or equal to (\d+)/);
    return `Độ dài tối thiểu phải từ ${match ? match[1] : '1'} ký tự`;
  }
  if (msg.includes('must be shorter than or equal to')) {
    const match = msg.match(/must be shorter than or equal to (\d+)/);
    return `Độ dài tối đa không quá ${match ? match[1] : ''} ký tự`;
  }
  if (msg.includes('must be a string')) return 'Dữ liệu nhập vào phải là chuỗi ký tự';
  if (msg.includes('must be a boolean')) return 'Dữ liệu nhập vào phải là giá trị đúng/sai';
  if (msg.includes('must be an integer') || msg.includes('must be a number')) {
    return 'Dữ liệu nhập vào phải là số hợp lệ';
  }
  if (msg.includes('must not be less than')) return 'Giá trị nhập vào nhỏ hơn mức tối thiểu cho phép';
  if (msg.includes('must not be greater than')) return 'Giá trị nhập vào vượt quá mức tối đa cho phép';
  if (msg.includes('must be one of the following values')) return 'Giá trị lựa chọn không hợp lệ';
  if (msg.includes('must be an object')) return 'Dữ liệu nhập vào phải là đối tượng hợp lệ';
  if (msg.includes('must be an array')) return 'Dữ liệu nhập vào phải là danh sách hợp lệ';
  if (msg === 'Unauthorized') return 'Vui lòng đăng nhập để tiếp tục';
  if (msg === 'Forbidden' || msg === 'Forbidden resource') {
    return 'Bạn không có quyền truy cập chức năng này';
  }
  if (msg === 'Not Found' || msg.startsWith('Cannot ')) {
    return 'Không tìm thấy tài nguyên hoặc đường dẫn yêu cầu';
  }
  if (msg === 'Internal server error') return 'Lỗi máy chủ nội bộ';
  return msg;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    if (response.headersSent) {
      return;
    }

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let message = 'Lỗi máy chủ nội bộ';
    let detail: unknown = undefined;

    if (exception instanceof HttpException) {
      const res = exception.getResponse() as Record<string, unknown> | string;
      if (typeof res === 'string') {
        message = translateErrorMessage(res);
      } else if (res && typeof res === 'object') {
        const rawMsg = res.message;
        if (Array.isArray(rawMsg)) {
          const translated = rawMsg.map((item) =>
            translateErrorMessage(String(item)),
          );
          message = translated.join(', ');
          detail = translated;
        } else if (typeof rawMsg === 'string') {
          message = translateErrorMessage(rawMsg);
          detail = res.detail;
        } else {
          message = translateErrorMessage(exception.message);
          detail = res.detail;
        }
      } else {
        message = translateErrorMessage(exception.message);
      }
    }

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.originalUrl} - ${status}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(status).json({
      status,
      success: false,
      message,
      ...(detail !== undefined ? { detail } : {}),
    });
  }
}
