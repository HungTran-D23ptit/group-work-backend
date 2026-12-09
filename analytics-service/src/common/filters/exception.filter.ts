import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { IErrorResponse } from '../interfaces/response.interface';

function hasMessage(value: unknown): value is { message: unknown; detail?: unknown } {
  return typeof value === 'object' && value !== null && 'message' in value;
}

function hasName(value: unknown, name: string): boolean {
  return typeof value === 'object' && value !== null && 'name' in value && (value as { name?: unknown }).name === name;
}

function hasErrorCode(value: unknown, code: number): boolean {
  return typeof value === 'object' && value !== null && 'code' in value && (value as { code?: unknown }).code === code;
}

function translateDateBasis(basis: string): string {
  if (basis === 'DUE_DATE') return 'hạn hoàn thành';
  if (basis === 'COMPLETED_AT') return 'ngày hoàn thành';
  if (basis === 'CREATED_AT') return 'ngày tạo';
  if (basis === 'UPDATED_AT') return 'ngày cập nhật';
  return 'mốc thời gian';
}

function translateErrorMessage(msg: string): string {
  if (!msg || typeof msg !== 'string') return 'Đã xảy ra lỗi không xác định';
  const exact: Record<string, string> = {
    Unauthorized: 'Vui lòng đăng nhập để tiếp tục',
    Forbidden: 'Bạn không có quyền truy cập chức năng này',
    'Forbidden resource': 'Bạn không có quyền truy cập chức năng này',
    'Not Found': 'Không tìm thấy tài nguyên yêu cầu',
    'Internal server error': 'Lỗi máy chủ nội bộ',
    'Service Unavailable Exception': 'Dịch vụ hiện không khả dụng, vui lòng thử lại sau',
    'Validation failed': 'Dữ liệu đầu vào không hợp lệ',
    'Access token is invalid or revoked': 'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi',
    'Access token is invalid': 'Phiên đăng nhập không hợp lệ',
    'An access token is required': 'Vui lòng đăng nhập để tiếp tục',
    'A Bearer access token is required': 'Vui lòng đăng nhập để tiếp tục',
    'Authenticated user information is required': 'Vui lòng đăng nhập để tiếp tục',
    'Authenticated identity required': 'Vui lòng đăng nhập để tiếp tục',
    'Authentication required': 'Vui lòng đăng nhập để tiếp tục',
    'Gateway user ID does not match the authenticated user': 'Thông tin xác thực người dùng không khớp',
    'Workspace rejected the access token': 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn',
    'You are not a member of this project': 'Bạn không phải thành viên của dự án này',
    'Project membership cannot be verified': 'Không thể xác minh tư cách thành viên dự án',
    'Insufficient project permissions': 'Bạn không có quyền thực hiện chức năng này trong dự án',
    'Workspace service timed out': 'Dịch vụ workspace phản hồi quá thời gian quy định',
    'Workspace service is unavailable': 'Dịch vụ workspace hiện không khả dụng',
    'Workspace returned an invalid membership': 'Dữ liệu thành viên từ workspace không hợp lệ',
    'Workspace returned an invalid membership role': 'Vai trò thành viên từ workspace không hợp lệ',
    'Board service timed out': 'Dịch vụ công việc phản hồi quá thời gian quy định',
    'Board service is unavailable': 'Dịch vụ công việc hiện không khả dụng',
    'Board service returned an invalid report source': 'Dữ liệu nguồn báo cáo từ dịch vụ công việc không hợp lệ',
    'Authentication service is unavailable': 'Dịch vụ xác thực hiện không khả dụng',
    'Authentication service could not verify the session': 'Không thể xác minh phiên đăng nhập',
    'Invalid authentication service response': 'Phản hồi từ dịch vụ xác thực không hợp lệ',
    'Invalid authentication service identity': 'Thông tin định danh từ dịch vụ xác thực không hợp lệ',
    'Board work database is unavailable': 'Nguồn dữ liệu công việc hiện không khả dụng',
    'Task analytics source returned invalid data': 'Dữ liệu phân tích từ nguồn công việc không hợp lệ',
    'Project ID must not be blank': 'Mã dự án không được để trống',
    'ALL scope must not include fromDate, toDate, dateBasis, or periodLabel': 'Phạm vi toàn bộ không được kèm ngày bắt đầu, ngày kết thúc hoặc tiêu chí thời gian',
    'Unsupported report scope mode': 'Chế độ phạm vi báo cáo không được hỗ trợ',
    'DATE_RANGE scope requires fromDate, toDate, and dateBasis': 'Phạm vi theo khoảng thời gian cần chọn đầy đủ từ ngày, đến ngày và tiêu chí lọc',
    'Invalid dateBasis': 'Tiêu chí thời gian không hợp lệ',
    'fromDate and toDate must be valid calendar dates (YYYY-MM-DD)': 'Ngày bắt đầu và ngày kết thúc phải đúng định dạng ngày hợp lệ',
    'fromDate must be earlier than or equal to toDate': 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc',
    'Invalid date range': 'Khoảng thời gian không hợp lệ',
    'periodLabel must not be blank when provided': 'Nhãn kỳ báo cáo không được để trống',
    'periodLabel must be at most 120 characters': 'Nhãn kỳ báo cáo tối đa 120 ký tự',
    'PERSONAL requires subjectUserId; PROJECT must omit it': 'Báo cáo cá nhân cần chọn thành viên; báo cáo dự án không chọn thành viên',
    'Title must not be blank': 'Tiêu đề báo cáo không được để trống',
    'Invalid page': 'Số trang không hợp lệ',
    'Invalid limit': 'Số bản ghi mỗi trang không hợp lệ',
    'Report not found': 'Không tìm thấy báo cáo',
    'Revision is required': 'Thiếu thông tin phiên bản chỉnh sửa của báo cáo',
    'No changes supplied': 'Không có thay đổi nào để lưu',
    'Invalid memberId': 'Mã thành viên không hợp lệ',
    'Invalid viewerIds': 'Danh sách người được chia sẻ không hợp lệ',
    'Report is not editable or revision changed; reload the report': 'Báo cáo không thể chỉnh sửa hoặc đã có thay đổi mới, vui lòng tải lại',
    'Report is not editable or revision changed': 'Báo cáo không thể chỉnh sửa hoặc đã có thay đổi mới',
    'Report status or revision changed; reload the report': 'Trạng thái hoặc phiên bản báo cáo đã thay đổi, vui lòng tải lại',
    'A newer version already exists in this report series; reload version history': 'Đã có phiên bản báo cáo mới hơn, vui lòng tải lại lịch sử phiên bản',
    'Another report version was created concurrently; reload version history': 'Một phiên bản báo cáo khác vừa được tạo đồng thời, vui lòng tải lại',
    'Not enough data to create a report': 'Không đủ dữ liệu công việc để tạo báo cáo',
    'Not enough data to refresh report snapshot': 'Không đủ dữ liệu công việc để làm mới dữ liệu báo cáo',
    'Not enough data to create a new report version': 'Không đủ dữ liệu công việc để tạo phiên bản báo cáo mới',
  };
  if (exact[msg]) return exact[msg];

  const missingDataMatch = msg.match(
    /^(Not enough data to (?:create a report|refresh report snapshot|create a new report version)) \((\d+) candidate task\(s\) lacked ([A-Za-z_]+) data\)$/,
  );
  if (missingDataMatch) {
    const [, prefix, count, basis] = missingDataMatch;
    const translatedPrefix = exact[prefix] || 'Không đủ dữ liệu công việc để xử lý báo cáo';
    return `${translatedPrefix} (có ${count} công việc chưa có ${translateDateBasis(basis)})`;
  }

  if (msg.startsWith('Required permission:')) {
    return 'Bạn không có quyền thực hiện chức năng này trong dự án';
  }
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
  if (msg.includes('must not be less than')) {
    const match = msg.match(/must not be less than (\d+)/);
    return `Giá trị tối thiểu phải từ ${match ? match[1] : '0'}`;
  }
  if (msg.includes('must not be greater than')) {
    const match = msg.match(/must not be greater than (\d+)/);
    return `Giá trị tối đa không vượt quá ${match ? match[1] : ''}`;
  }
  if (msg.includes('must be a string')) return 'Dữ liệu nhập vào phải là chuỗi ký tự';
  if (msg.includes('must be a boolean')) return 'Dữ liệu nhập vào phải là giá trị đúng/sai';
  if (msg.includes('must be an integer') || msg.includes('must be a number')) {
    return 'Dữ liệu nhập vào phải là số hợp lệ';
  }
  if (msg.includes('must be an array')) return 'Dữ liệu nhập vào phải là danh sách hợp lệ';
  if (msg.includes('must be one of the following values')) return 'Giá trị lựa chọn không hợp lệ';
  if (msg.includes('must be a valid ISO 8601 date string')) return 'Định dạng thời gian không hợp lệ';
  if (msg.includes('timed out')) return 'Dịch vụ phản hồi quá thời gian quy định';
  if (msg.includes('is unavailable')) return 'Dịch vụ hiện không khả dụng, vui lòng thử lại sau';
  if (msg.startsWith('Cannot ')) return 'Không tìm thấy đường dẫn yêu cầu';
  return msg;
}

@Catch()
export class ResponseExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ResponseExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();
    if (response.headersSent) {
      return;
    }

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Lỗi máy chủ nội bộ';
    let detail: unknown = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      if (status !== HttpStatus.INTERNAL_SERVER_ERROR) {
        const body: unknown = exception.getResponse();
        message = translateErrorMessage(exception.message);
        if (typeof body === 'string') {
          message = translateErrorMessage(body);
        } else if (hasMessage(body)) {
          if (typeof body.message === 'string') {
            message = translateErrorMessage(body.message);
            detail = body.detail;
          } else if (Array.isArray(body.message) && body.message.every(
            (item: unknown): item is string => typeof item === 'string',
          )) {
            const translated = body.message.map((item) => translateErrorMessage(item));
            message = translated.join(', ');
            detail = translated;
          }
        }
      }
    } else if (hasName(exception, 'CastError')) {
      status = HttpStatus.BAD_REQUEST;
      message = 'Mã định danh không hợp lệ';
    } else if (hasName(exception, 'ValidationError')) {
      status = HttpStatus.BAD_REQUEST;
      message = 'Dữ liệu đầu vào không hợp lệ';
    } else if (hasErrorCode(exception, 11000)) {
      status = HttpStatus.CONFLICT;
      message = 'Dữ liệu đã tồn tại hoặc xảy ra xung đột';
    } else if (hasName(exception, 'MongoOperationTimeoutError')) {
      status = HttpStatus.GATEWAY_TIMEOUT;
      message = 'Truy vấn cơ sở dữ liệu quá thời gian quy định';
    } else if (hasName(exception, 'MongoNetworkError') || hasName(exception, 'MongoServerSelectionError')) {
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message = 'Cơ sở dữ liệu hiện không khả dụng';
    }

    if (status === HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.path} - ${status}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    const body: IErrorResponse = {
      status,
      success: false,
      message,
      ...(detail !== undefined ? { detail } : {}),
    };

    response.status(status).json(body);
  }
}
