import {
    ExceptionFilter,
    Catch,
    ArgumentsHost,
    HttpException,
    HttpStatus,
    Logger,
    BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Sentry from '@sentry/node';
import { Request, Response } from 'express';
import { IErrorResponse } from '../interfaces/response.interface';

function translateValidatorMsg(msg: string): string {
    if (!msg || typeof msg !== 'string') return msg;
    if (msg.includes('must be longer than or equal to')) {
        const matches = msg.match(/must be longer than or equal to (\d+)/);
        const count = matches ? matches[1] : '6';
        if (msg.toLowerCase().includes('password')) {
            return `Mật khẩu phải có tối thiểu ${count} ký tự`;
        }
        return `Độ dài tối thiểu phải từ ${count} ký tự`;
    }
    if (msg.includes('must be shorter than or equal to')) {
        const matches = msg.match(/must be shorter than or equal to (\d+)/);
        const count = matches ? matches[1] : '';
        return `Độ dài tối đa không quá ${count} ký tự`;
    }
    if (msg.includes('must be an email')) {
        return 'Email không đúng định dạng';
    }
    if (msg.includes('should not be empty')) {
        if (msg.toLowerCase().includes('email')) return 'Email không được để trống';
        if (msg.toLowerCase().includes('password')) return 'Mật khẩu không được để trống';
        return 'Vui lòng không để trống trường này';
    }
    if (msg.includes('must be a string')) {
        return 'Dữ liệu nhập vào phải là chuỗi ký tự';
    }
    if (msg.includes('must be a boolean')) {
        return 'Dữ liệu nhập vào phải là giá trị đúng/sai';
    }
    if (msg.includes('must be an integer') || msg.includes('must be a number')) {
        return 'Dữ liệu nhập vào phải là số hợp lệ';
    }
    if (msg.includes('must be an array')) {
        return 'Dữ liệu nhập vào phải là danh sách hợp lệ';
    }
    if (msg.includes('must be one of the following values')) {
        return 'Giá trị lựa chọn không hợp lệ';
    }
    if (msg.includes('should not exist')) {
        return 'Yêu cầu chứa trường dữ liệu không được phép';
    }
    if (msg === 'Session has been revoked') {
        return 'Phiên đăng nhập đã bị thu hồi, vui lòng đăng nhập lại';
    }
    if (msg === 'Invalid token payload' || msg === 'Invalid token type' || msg === 'Invalid token structure') {
        return 'Phiên đăng nhập không hợp lệ, vui lòng đăng nhập lại';
    }
    if (msg === 'Unauthorized') {
        return 'Vui lòng đăng nhập để tiếp tục';
    }
    if (msg === 'Forbidden resource' || msg === 'Forbidden') {
        return 'Bạn không có quyền truy cập chức năng này';
    }
    if (msg === 'Not Found') {
        return 'Không tìm thấy tài nguyên yêu cầu';
    }
    if (msg === 'Internal server error') {
        return 'Lỗi máy chủ nội bộ';
    }
    return msg;
}

@Catch()
export class ResponseExceptionFilter implements ExceptionFilter {
    private readonly logger = new Logger(ResponseExceptionFilter.name);

    constructor(private readonly configService: ConfigService) {
        this.initializeSentry();
    }

    catch(exception: unknown, host: ArgumentsHost): void {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse<Response>();
        const request = ctx.getRequest<Request>();

        const statusCode =
            exception instanceof HttpException
                ? exception.getStatus()
                : HttpStatus.INTERNAL_SERVER_ERROR;

        let message = 'Lỗi máy chủ nội bộ';
        let detail: any = undefined;

        if (exception instanceof BadRequestException) {
            const exceptionResponse = exception.getResponse() as any;
            const rawMsg = exceptionResponse.message;
            if (Array.isArray(rawMsg)) {
                message = rawMsg.map(translateValidatorMsg).join(', ');
                detail = rawMsg.map(translateValidatorMsg);
            } else if (typeof rawMsg === 'string') {
                message = translateValidatorMsg(rawMsg);
            } else if (exceptionResponse.detail) {
                detail = exceptionResponse.detail;
            }
        } else if (exception instanceof HttpException) {
            const exceptionResponse = exception.getResponse() as any;
            if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
                const rawMessage = exceptionResponse.message;
                if (Array.isArray(rawMessage)) {
                    const translated = rawMessage.map(translateValidatorMsg);
                    message = translated.join(', ');
                    detail = translated;
                } else {
                    message = translateValidatorMsg(rawMessage || exception.message);
                    detail = exceptionResponse.detail;
                }
            } else {
                message = translateValidatorMsg(exception.message);
            }
        }

        const errorResponse: IErrorResponse = {
            status: statusCode,
            success: false,
            message,
            ...(detail !== undefined ? { detail } : {}),
        };

        if (statusCode === HttpStatus.INTERNAL_SERVER_ERROR) {
            this.logger.error(`${request.method} ${request.url} - ${statusCode}`, exception);
            this.captureSentryException(exception, request);
        }

        response.status(statusCode).json(errorResponse);
    }

    private initializeSentry(): void {
        const sentryDsn = this.configService.get<string>('sentry.dsn');
        if (sentryDsn) {
            Sentry.init({
                dsn: sentryDsn,
                environment: this.configService.get<string>('app.env'),
                tracesSampleRate: 1.0,
            });
        }
    }

    private captureSentryException(exception: unknown, request: Request): void {
        Sentry.withScope(scope => {
            scope.setExtra('requestUrl', request.url);
            scope.setExtra('method', request.method);
            scope.setExtra('body', request.body);
            scope.setExtra('query', request.query);

            if (exception instanceof Error) {
                Sentry.captureException(exception);
            } else {
                Sentry.captureMessage(String(exception));
            }
        });
    }
}
