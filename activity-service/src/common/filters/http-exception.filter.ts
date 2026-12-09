import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiErrorResponse } from '../interfaces/api-response.interface';

interface ResolvedError {
  status: number;
  message: string;
  detail?: unknown;
}

function hasName(value: unknown, name: string): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    value.name === name
  );
}

function translateErrorMessage(msg: string): string {
  if (!msg || typeof msg !== 'string') return 'Đã xảy ra lỗi không xác định';
  const exact: Record<string, string> = {
    Unauthorized: 'Vui lòng đăng nhập để tiếp tục',
    Forbidden: 'Bạn không có quyền truy cập chức năng này',
    'Forbidden resource': 'Bạn không có quyền truy cập chức năng này',
    'Not Found': 'Không tìm thấy tài nguyên yêu cầu',
    'Internal server error': 'Lỗi máy chủ nội bộ',
    'Validation failed': 'Dữ liệu đầu vào không hợp lệ',
    'One of the identifiers is not valid': 'Mã định danh không hợp lệ',
    'You are no longer a member of this project': 'Bạn không còn là thành viên của dự án này',
    'You are not a member of this project': 'Bạn không phải thành viên của dự án này',
    'Workspace rejected the access token': 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn',
    'A bearer access token is required': 'Vui lòng đăng nhập để tiếp tục',
    'Authenticated user information is required': 'Vui lòng đăng nhập để tiếp tục',
    'Authenticated user is missing': 'Vui lòng đăng nhập để tiếp tục',
    'from must be earlier than or equal to to': 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc',
    'Internal service token is invalid': 'Mã xác thực nội bộ không hợp lệ',
    'Project ID is required': 'Thiếu mã dự án',
    'Gateway user ID does not match the authenticated Workspace user':
      'Thông tin xác thực người dùng không khớp',
    'The referenced object was deleted': 'Đối tượng liên quan không còn tồn tại',
    'Notification not found': 'Không tìm thấy thông báo',
    'Activity not found': 'Không tìm thấy nhật ký hoạt động',
  };
  if (exact[msg]) return exact[msg];
  if (msg.includes('must be an email')) return 'Email không đúng định dạng';
  if (msg.includes('should not be empty')) return 'Vui lòng không để trống trường bắt buộc';
  if (msg.includes('should not exist')) return 'Yêu cầu chứa trường dữ liệu không được phép';
  if (msg.includes('must be a string')) return 'Dữ liệu nhập vào phải là chuỗi ký tự';
  if (msg.includes('must be a boolean')) return 'Dữ liệu nhập vào phải là giá trị đúng/sai';
  if (msg.includes('must be an integer') || msg.includes('must be a number')) {
    return 'Dữ liệu nhập vào phải là số hợp lệ';
  }
  if (msg.includes('must be a valid ISO 8601 date string')) {
    return 'Định dạng thời gian không hợp lệ';
  }
  if (msg.includes('must be one of the following values')) {
    return 'Giá trị lựa chọn không hợp lệ';
  }
  if (msg.includes('timed out')) return 'Dịch vụ phản hồi quá thời gian quy định';
  if (msg.includes('is unavailable') || msg.includes('Unable to communicate')) {
    return 'Dịch vụ hiện không khả dụng, vui lòng thử lại sau';
  }
  if (msg.startsWith('Cannot ')) return 'Không tìm thấy đường dẫn yêu cầu';
  return msg;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();
    if (response.headersSent) {
      return;
    }

    const { status, message, detail } = this.resolve(exception);
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.originalUrl} - ${status}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const body: ApiErrorResponse = {
      status,
      success: false,
      message,
      ...(detail !== undefined ? { detail } : {}),
    };
    response.status(status).json(body);
  }

  private resolve(exception: unknown): ResolvedError {
    if (exception instanceof HttpException) {
      const { message, detail } = this.readHttpError(exception);
      return {
        status: exception.getStatus(),
        message,
        ...(detail !== undefined ? { detail } : {}),
      };
    }
    if (hasName(exception, 'CastError')) {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Mã định danh không hợp lệ',
      };
    }
    if (hasName(exception, 'ValidationError')) {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Dữ liệu đầu vào không hợp lệ',
      };
    }
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Lỗi máy chủ nội bộ',
    };
  }

  private readHttpError(exception: HttpException): {
    message: string;
    detail?: unknown;
  } {
    const body = exception.getResponse();
    if (typeof body === 'string') {
      return { message: translateErrorMessage(body) };
    }
    if (typeof body === 'object' && body !== null) {
      const record = body as Record<string, unknown>;
      const rawMessage = record.message;
      if (Array.isArray(rawMessage)) {
        const translated = rawMessage.map((item) =>
          translateErrorMessage(String(item)),
        );
        return { message: translated.join(', '), detail: translated };
      }
      if (typeof rawMessage === 'string') {
        return {
          message: translateErrorMessage(rawMessage),
          ...(record.detail !== undefined ? { detail: record.detail } : {}),
        };
      }
    }
    return { message: translateErrorMessage(exception.message) };
  }
}
