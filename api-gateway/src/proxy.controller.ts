import {
  Controller,
  All,
  Req,
  Res,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { HttpService } from '@nestjs/axios';
import { AxiosError, Method } from 'axios';
import { firstValueFrom } from 'rxjs';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from './auth/jwt-auth.guard';

const RETRYABLE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MAX_GET_ATTEMPTS = 2;
const RETRY_DELAY_MS = 150;

@ApiTags('Microservices Proxy')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api')
export class ProxyController {
  private readonly authUrl: string;
  private readonly workspaceUrl: string;
  private readonly boardUrl: string;
  private readonly activityUrl: string;
  private readonly analyticsUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly httpService: HttpService) {
    this.authUrl =
      process.env.AUTH_SERVICE_URL || 'http://localhost:9001';
    this.workspaceUrl =
      process.env.WORKSPACE_SERVICE_URL || 'http://localhost:3001';
    this.boardUrl = process.env.BOARD_SERVICE_URL || 'http://localhost:3002';
    this.activityUrl =
      process.env.ACTIVITY_SERVICE_URL || 'http://localhost:3003';
    this.analyticsUrl =
      process.env.ANALYTICS_SERVICE_URL || 'http://localhost:3004';
    this.timeoutMs = parseInt(process.env.PROXY_TIMEOUT_MS || '5000', 10);
  }

  private resolveTarget(
    path: string,
  ): { base: string; targetPath: string } | null {
    if (path.startsWith('/api/internal')) {
      return null;
    }
    if (
      path.startsWith('/api/auth') ||
      path.startsWith('/api/user') ||
      path.startsWith('/api/admin/user') ||
      path.startsWith('/api/admin/roles') ||
      path.startsWith('/api/admin/permissions')
    ) {
      return { base: this.authUrl, targetPath: path.replace('/api', '') };
    }
    if (
      path.startsWith('/api/workspaces') ||
      path.startsWith('/api/projects')
    ) {
      return { base: this.workspaceUrl, targetPath: path.replace('/api', '') };
    }
    if (
      path.startsWith('/api/boards') ||
      path.startsWith('/api/tasks') ||
      path.startsWith('/api/work')
    ) {
      return { base: this.boardUrl, targetPath: path.replace('/api', '') };
    }
    if (
      path.startsWith('/api/activities') ||
      path.startsWith('/api/notifications')
    ) {
      return { base: this.activityUrl, targetPath: path.replace('/api', '') };
    }
    if (path.startsWith('/api/analytics')) {
      return { base: this.analyticsUrl, targetPath: path.replace('/api', '') };
    }
    return null;
  }

  private isTimeoutError(error: AxiosError): boolean {
    return error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
  }

  private isTransientError(error: AxiosError): boolean {
    if (!error.response) {
      return true;
    }
    return error.response.status >= 500;
  }

  @All('*')
  @ApiOperation({
    summary: 'Định tuyến request tới microservice đích và xác thực JWT token',
  })
  async forward(@Req() req: Request, @Res() res: Response) {
    const rawPath = req.originalUrl.split('?')[0];
    const resolved = this.resolveTarget(rawPath);

    if (!resolved) {
      return res.status(HttpStatus.NOT_FOUND).json({
        status: HttpStatus.NOT_FOUND,
        success: false,
        message: `Đường dẫn ${req.method} ${rawPath} không tồn tại trên API Gateway`,
      });
    }

    const queryString = req.originalUrl.includes('?')
      ? req.originalUrl.substring(req.originalUrl.indexOf('?'))
      : '';
    const targetUrl = `${resolved.base}${resolved.targetPath}${queryString}`;

    const requestContentType = req.headers['content-type'];
    const contentType = Array.isArray(requestContentType)
      ? requestContentType[0] || 'application/json'
      : requestContentType || 'application/json';
    const isMultipart = contentType
      .toLowerCase()
      .startsWith('multipart/form-data');
    const isFileDownload =
      rawPath.endsWith('/file') ||
      rawPath.endsWith('/export') ||
      rawPath.startsWith('/api/user/avatar/');

    const headers: Record<string, string> = {
      'content-type': contentType,
    };
    if (isMultipart && req.headers['content-length']) {
      headers['content-length'] = req.headers['content-length'];
    }

    if (req.headers['authorization']) {
      headers['authorization'] = req.headers['authorization'] as string;
    }
    if (req.headers['x-user-id']) {
      headers['x-user-id'] = req.headers['x-user-id'] as string;
    }
    if (req.headers['x-user-email']) {
      headers['x-user-email'] = req.headers['x-user-email'] as string;
    }
    if (req.headers['x-user-name']) {
      headers['x-user-name'] = req.headers['x-user-name'] as string;
    }
    if (req.headers['x-user-permissions']) {
      headers['x-user-permissions'] = req.headers['x-user-permissions'] as string;
    }

    const maxAttempts =
      !isMultipart && RETRYABLE_METHODS.has(req.method.toUpperCase())
        ? MAX_GET_ATTEMPTS
        : 1;
    let lastError: AxiosError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const response = await firstValueFrom(
          this.httpService.request({
            method: req.method.toUpperCase() as Method,
            url: targetUrl,
            headers,
            data: isMultipart
              ? req
              : ['POST', 'PUT', 'PATCH'].includes(req.method)
                ? req.body
                : undefined,
            responseType: isFileDownload ? 'arraybuffer' : 'json',
            maxBodyLength: 11 * 1024 * 1024,
            timeout: this.timeoutMs,
          }),
        );

        if (isFileDownload) {
          const contentTypeHeader = response.headers['content-type'];
          const dispositionHeader = response.headers['content-disposition'];
          if (typeof contentTypeHeader === 'string') {
            res.setHeader('content-type', contentTypeHeader);
          }
          if (typeof dispositionHeader === 'string') {
            res.setHeader('content-disposition', dispositionHeader);
          }
          return res.status(response.status).send(response.data);
        }

        return res.status(response.status).json(response.data);
      } catch (error) {
        const axiosError = error as AxiosError;
        lastError = axiosError;

        if (axiosError.response && axiosError.response.status < 500) {
          if (isFileDownload) {
            const errorContentType = axiosError.response.headers['content-type'];
            if (typeof errorContentType === 'string') {
              res.setHeader('content-type', errorContentType);
            }
            return res
              .status(axiosError.response.status)
              .send(axiosError.response.data);
          }
          return res
            .status(axiosError.response.status)
            .json(axiosError.response.data);
        }

        if (attempt < maxAttempts && this.isTransientError(axiosError)) {
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_DELAY_MS * attempt),
          );
          continue;
        }
        break;
      }
    }

    if (lastError?.response) {
      if (isFileDownload) {
        const errorContentType = lastError.response.headers['content-type'];
        if (typeof errorContentType === 'string') {
          res.setHeader('content-type', errorContentType);
        }
        return res
          .status(lastError.response.status)
          .send(lastError.response.data);
      }
      return res
        .status(lastError.response.status)
        .json(lastError.response.data);
    }

    if (lastError && this.isTimeoutError(lastError)) {
      return res.status(HttpStatus.GATEWAY_TIMEOUT).json({
        status: HttpStatus.GATEWAY_TIMEOUT,
        success: false,
        message: `Dịch vụ tại ${resolved.base} phản hồi quá thời gian quy định`,
      });
    }

    return res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      success: false,
      message: `Dịch vụ tại ${resolved.base} hiện không khả dụng`,
    });
  }
}
