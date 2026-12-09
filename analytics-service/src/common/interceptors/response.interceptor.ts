import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Response } from 'express';
import { Observable, map } from 'rxjs';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator';
import { IApiResponse } from '../interfaces/response.interface';

const SUCCESS_MESSAGES: Readonly<Record<number, string>> = {
  200: 'Thành công',
  201: 'Tạo thành công',
  202: 'Đã tiếp nhận yêu cầu',
  204: 'Không có nội dung',
  206: 'Nội dung một phần',
};

@Injectable()
export class ResponseInterceptor implements NestInterceptor<unknown, unknown> {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler<unknown>): Observable<unknown> {
    const response = context.switchToHttp().getResponse<Response>();
    const customMessage = this.reflector.getAllAndOverride<string | undefined>(
      RESPONSE_MESSAGE_KEY,
      [context.getHandler(), context.getClass()],
    );

    return next.handle().pipe(
      map((data: unknown): IApiResponse<unknown> | StreamableFile | undefined => {
        if (data instanceof StreamableFile) return data;
        if (response.headersSent || response.statusCode === 204) return undefined;

        const status = response.statusCode;
        return {
          status,
          success: true,
          message: customMessage || SUCCESS_MESSAGES[status] || 'Thành công',
          data: data ?? null,
        };
      }),
    );
  }
}
