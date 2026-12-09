import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  MongoNetworkError,
  MongoOperationTimeoutError,
  MongoServerError,
  MongoServerSelectionError,
} from 'mongodb';
import { ApiErrorResponse } from '../interfaces/api-response.interface';

interface ResolvedError {
  status: number;
  message: string;
  detail?: unknown;
}

function hasStringProperty<TKey extends string>(
  value: unknown,
  key: TKey,
): value is Record<TKey, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    key in value &&
    typeof (value as Record<TKey, unknown>)[key] === 'string'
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
    'The resource already exists': 'Tài nguyên đã tồn tại',
    'The database operation timed out': 'Truy vấn cơ sở dữ liệu quá thời gian quy định',
    'The database is unavailable': 'Cơ sở dữ liệu hiện không khả dụng',
    'A bearer access token is required': 'Vui lòng đăng nhập để tiếp tục',
    'Authenticated user information is required': 'Vui lòng đăng nhập để tiếp tục',
    'Internal service token is invalid': 'Mã xác thực nội bộ không hợp lệ',
    'Project ID is required': 'Thiếu mã dự án',
    'Project was not found in Workspace': 'Không tìm thấy dự án',
    'The project must be active': 'Dự án đã đóng, chỉ cho phép xem và không thể chỉnh sửa',
    'Your project role cannot perform this action': 'Bạn không có quyền thực hiện chức năng này trong dự án',
    'You are not a member of this project': 'Bạn không phải thành viên của dự án này',
    'You are no longer a member of this project': 'Bạn không còn là thành viên của dự án này',
    'You do not have permission to perform this action in this project':
      'Bạn không có quyền thực hiện chức năng này trong dự án',
    'The project is closed and read-only': 'Dự án đã đóng và chỉ cho phép xem',
    'The object no longer exists': 'Đối tượng không còn tồn tại',
    'Task not found': 'Không tìm thấy công việc',
    'Task was not found in this project': 'Không tìm thấy công việc trong dự án này',
    'Comment not found': 'Không tìm thấy bình luận',
    'Comment was not found on this task': 'Không tìm thấy bình luận trên công việc này',
    'Label not found': 'Không tìm thấy nhãn',
    'Label was not found in this project': 'Không tìm thấy nhãn trong dự án này',
    'A label was not found in this project': 'Một nhãn đã chọn không tồn tại trong dự án này',
    'A label with this name already exists in the project': 'Tên nhãn đã tồn tại trong dự án',
    'A task changed while removing the label': 'Công việc vừa thay đổi khi đang gỡ nhãn, vui lòng thử lại',
    'Document not found': 'Không tìm thấy tài liệu',
    'Document was not found in this project': 'Không tìm thấy tài liệu trong dự án này',
    'Requirement not found': 'Không tìm thấy yêu cầu',
    'Requirement was not found in this project': 'Không tìm thấy yêu cầu trong dự án này',
    'Requirement was already accepted and can no longer be edited': 'Yêu cầu đã được chấp nhận nên không thể chỉnh sửa',
    'Requirement was accepted or deleted in the meantime': 'Yêu cầu vừa được chấp nhận hoặc đã bị xóa',
    'Requirement still has linked evidence; remove the links first': 'Yêu cầu vẫn còn minh chứng liên kết, vui lòng gỡ liên kết trước',
    'Could not allocate a requirement code, please retry': 'Không thể cấp mã yêu cầu, vui lòng thử lại',
    'Evidence not found': 'Không tìm thấy minh chứng',
    'Evidence was not found in this project': 'Không tìm thấy minh chứng trong dự án này',
    'Evidence link was not found': 'Không tìm thấy liên kết minh chứng',
    'Evidence does not contain a file': 'Minh chứng này không có tệp đính kèm',
    'Evidence is already attached to a different requirement': 'Minh chứng đã được gắn với yêu cầu khác',
    'Evidence is already attached to a different task': 'Minh chứng đã được gắn với công việc khác',
    'Only approved evidence can be replaced': 'Chỉ minh chứng đã duyệt mới có thể thay thế',
    'Checklist item not found': 'Không tìm thấy mục checklist',
    'Checklist item was not found on this task': 'Không tìm thấy mục checklist trên công việc này',
    'Blocker was not found on this task': 'Không tìm thấy trở ngại trên công việc này',
    'Blocker is already resolved': 'Trở ngại này đã được xử lý trước đó',
    'Extension request was not found on this task': 'Không tìm thấy yêu cầu gia hạn trên công việc này',
    'Extension request was already decided or cancelled': 'Yêu cầu gia hạn đã được xử lý hoặc đã hủy',
    'Only pending extension requests can be cancelled': 'Chỉ có thể hủy yêu cầu gia hạn đang chờ duyệt',
    'Only the requester can cancel this extension request': 'Chỉ người gửi yêu cầu mới có thể hủy gia hạn này',
    'Only the task assignee can request an extension': 'Chỉ người phụ trách công việc mới có thể xin gia hạn',
    'Only the Owner can decide extension requests': 'Chỉ Chủ dự án mới có thể duyệt yêu cầu gia hạn',
    'You cannot decide your own extension request': 'Bạn không thể tự duyệt yêu cầu gia hạn của chính mình',
    'This task already has a pending extension request': 'Công việc này đã có yêu cầu gia hạn đang chờ duyệt',
    'Requested due date must be in the future': 'Hạn gia hạn mới phải ở trong tương lai',
    'Requested due date must be later than the current due date': 'Hạn gia hạn mới phải sau hạn hoàn thành hiện tại',
    'requestedDueDate is invalid': 'Ngày gia hạn yêu cầu không hợp lệ',
    'A file is required': 'Vui lòng chọn tệp đính kèm',
    'A replacement file or link is required': 'Vui lòng cung cấp tệp hoặc liên kết thay thế',
    'Unsupported file type': 'Định dạng tệp không được hỗ trợ',
    'Unsupported evidence file type': 'Định dạng tệp minh chứng không được hỗ trợ',
    'The stored file was not found': 'Không tìm thấy tệp đã lưu',
    'The stored file is no longer available': 'Tệp đã lưu không còn khả dụng',
    'A reason is required when rejecting': 'Vui lòng nhập lý do khi từ chối',
    'A task cannot depend on itself': 'Công việc không thể phụ thuộc vào chính nó',
    'A Viewer cannot be assigned a task': 'Không thể giao công việc cho Người xem',
    'The assignee must be an active member of this project': 'Người phụ trách phải là thành viên đang hoạt động của dự án',
    'Members can only assign new tasks to themselves': 'Thành viên chỉ có thể tự giao công việc mới cho chính mình',
    'Viewers cannot change tasks': 'Người xem không có quyền chỉnh sửa công việc',
    'Viewers cannot change comments': 'Người xem không có quyền bình luận',
    'Viewers cannot submit task results': 'Người xem không có quyền nộp kết quả công việc',
    'Viewers cannot upload documents': 'Người xem không có quyền tải tài liệu lên',
    'Only the author can change this comment': 'Chỉ tác giả mới có thể sửa hoặc xóa bình luận này',
    'Only a project Owner can read requirement alerts': 'Chỉ Chủ dự án mới có quyền xem cảnh báo yêu cầu',
    'Only a project Owner can review evidence': 'Chỉ Chủ dự án mới có quyền duyệt minh chứng',
    'Only a project Owner can review results': 'Chỉ Chủ dự án mới có quyền duyệt kết quả công việc',
    'You cannot review your own task result': 'Bạn không thể tự duyệt kết quả do chính mình nộp',
    'Only the Owner or the task assignee can change its dependencies': 'Chỉ Chủ dự án hoặc người phụ trách mới có thể chỉnh sửa phụ thuộc',
    'Only the Owner or the task assignee can report a blocker': 'Chỉ Chủ dự án hoặc người phụ trách mới có thể báo cáo trở ngại',
    'Only the Owner, the reporter or the task assignee can resolve this blocker': 'Chỉ Chủ dự án, người báo cáo hoặc người phụ trách mới có thể đóng trở ngại này',
    'No document fields were provided': 'Không có thông tin tài liệu nào để cập nhật',
    'No evidence fields were provided': 'Không có thông tin minh chứng nào để cập nhật',
    'Nothing to update': 'Không có thông tin nào để cập nhật',
    'Provide a name or color': 'Vui lòng nhập tên hoặc màu nhãn',
    'Provide a title or completed value': 'Vui lòng nhập tiêu đề hoặc trạng thái hoàn thành',
    'Task is already done': 'Công việc này đã hoàn thành',
    'This task is already done': 'Công việc này đã hoàn thành',
    'This task is no longer in review': 'Công việc này không còn ở trạng thái chờ duyệt',
    'Task result was not found for this task': 'Không tìm thấy kết quả đã nộp cho công việc này',
    'This result has already been reviewed': 'Kết quả này đã được duyệt trước đó',
    'This task already has a result waiting for review': 'Công việc này đã có kết quả đang chờ duyệt',
    'Only an assignee of this task can submit its result': 'Chỉ người phụ trách công việc mới có thể nộp kết quả',
    'Task must be TODO or IN_PROGRESS': 'Chỉ thực hiện được khi công việc đang ở trạng thái Cần làm hoặc Đang làm',
    'Only completed tasks can be reopened': 'Chỉ công việc đã hoàn thành mới có thể mở lại',
    'The task changed while saving': 'Công việc vừa thay đổi khi đang lưu, vui lòng thử lại',
    'The task has changed. Reload it and retry.': 'Công việc vừa có thay đổi mới, vui lòng tải lại và thử lại',
    'The comment changed while saving': 'Bình luận vừa thay đổi khi đang lưu, vui lòng thử lại',
    'The comment has changed. Reload it and retry.': 'Bình luận vừa có thay đổi mới, vui lòng tải lại và thử lại',
    'The task has references that prevent deletion': 'Công việc đang có dữ liệu liên kết nên không thể xóa',
    'All prerequisites must be completed first': 'Cần hoàn thành tất cả công việc tiền đề trước',
    'Complete the prerequisite tasks before moving this card': 'Cần hoàn thành các công việc tiền đề trước khi di chuyển thẻ này',
    'Reopen completed dependent tasks first': 'Cần mở lại các công việc phụ thuộc đã hoàn thành trước',
    'Reopen this task with a reason to move it into In Progress': 'Vui lòng mở lại công việc kèm lý do trước khi chuyển sang Đang làm',
    'Review the pending result to move this task out of Review': 'Vui lòng duyệt kết quả đang chờ để chuyển công việc khỏi Chờ duyệt',
    'Submit a result to move this task into Review': 'Vui lòng nộp kết quả để chuyển công việc sang Chờ duyệt',
    'A column already has this name': 'Tên cột trạng thái đã tồn tại trên bảng',
    'Each status group must keep at least one column': 'Mỗi nhóm trạng thái cần giữ tối thiểu 1 cột',
    'Move all tasks out of this column before deleting it': 'Vui lòng chuyển hết công việc sang cột khác trước khi xóa cột này',
    'Send every current column ID exactly once': 'Danh sách thứ tự cột không khớp với bảng hiện tại',
    'The board has changed. Reload it and retry.': 'Bảng Kanban vừa có thay đổi, vui lòng tải lại và thử lại',
    'The Kanban column was not found in this project': 'Không tìm thấy cột Kanban trong dự án này',
    'Invalid cursor for this Kanban column': 'Con trỏ phân trang của cột Kanban không hợp lệ',
    'The card used by this cursor has moved or been deleted. Reload the column.': 'Thẻ làm mốc phân trang đã bị di chuyển hoặc xóa, vui lòng tải lại cột',
    'The next card must be another card in the destination column. Reload the column.': 'Vị trí đặt thẻ không còn hợp lệ, vui lòng tải lại cột',
    'dueTo must be on or after dueFrom': 'Ngày kết thúc hạn chót phải từ ngày bắt đầu trở đi',
    'to must be on or after from': 'Ngày kết thúc phải từ ngày bắt đầu trở đi',
    'Supply view and anchor or both from and to': 'Vui lòng cung cấp chế độ xem và mốc ngày hoặc đầy đủ từ ngày và đến ngày',
    'Timeline boundaries must be YYYY-MM-DD dates': 'Mốc thời gian phải đúng định dạng YYYY-MM-DD',
    'Project access context is missing': 'Không xác định được quyền truy cập dự án',
    'You cannot access this workspace': 'Bạn không có quyền truy cập không gian làm việc này',
    'Workspace rejected the access token': 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn',
    'Workspace timed out': 'Dịch vụ workspace phản hồi quá thời gian quy định',
    'Workspace assignee lookup is unavailable': 'Không thể kiểm tra thông tin người phụ trách từ workspace',
    'Workspace project lookup is unavailable': 'Không thể kiểm tra thông tin dự án từ workspace',
    'Workspace project membership list is unavailable': 'Không thể tải danh sách thành viên dự án từ workspace',
    'Workspace returned an invalid assignee membership': 'Thông tin thành viên nhận việc từ workspace không hợp lệ',
    'Workspace returned an invalid project list': 'Danh sách dự án từ workspace không hợp lệ',
    'Workspace returned an invalid project member': 'Thông tin thành viên dự án từ workspace không hợp lệ',
    'Workspace returned an invalid project membership list': 'Danh sách thành viên từ workspace không hợp lệ',
    'Workspace returned an invalid project status': 'Trạng thái dự án từ workspace không hợp lệ',
    'Document file is missing from storage': 'Tệp tài liệu không tồn tại trên hệ thống lưu trữ',
    'Evidence was not found': 'Không tìm thấy minh chứng',
    'Evidence file is missing from storage': 'Tệp minh chứng không tồn tại trên hệ thống lưu trữ',
    'Task result was not found': 'Không tìm thấy kết quả công việc',
    'Task result submission not found': 'Không tìm thấy bản nộp kết quả công việc',
    'Task extension request not found': 'Không tìm thấy yêu cầu gia hạn',
    'Blocker not found': 'Không tìm thấy vấn đề chặn',
    'Viewers cannot change checklist items': 'Người xem không có quyền chỉnh sửa checklist',
    'Viewers cannot comment on tasks': 'Người xem không có quyền bình luận công việc',
    'Only the project Owner can perform this action': 'Chỉ Chủ dự án mới có quyền thực hiện thao tác này',
    'Only a project Owner can perform this action': 'Chỉ Chủ dự án mới có quyền thực hiện thao tác này',
    'Only a project Owner can manage Kanban columns': 'Chỉ Chủ dự án mới có quyền quản lý cột Kanban',
    'Only a project Owner can delete tasks': 'Chỉ Chủ dự án mới có quyền xóa công việc',
    'Only a project Owner can reopen tasks': 'Chỉ Chủ dự án mới có quyền mở lại công việc',
    'Only a project Owner can approve or reject extension requests': 'Chỉ Chủ dự án mới có quyền duyệt hoặc từ chối yêu cầu gia hạn',
    'Only the author can edit or delete this comment': 'Chỉ tác giả mới có quyền sửa hoặc xóa bình luận này',
    'Only an assignee of this task can request an extension': 'Chỉ người phụ trách công việc mới có quyền xin gia hạn',
    'Members can only edit tasks they are assigned or created unassigned': 'Thành viên chỉ có thể sửa công việc được giao cho mình hoặc do mình tạo chưa giao',
    'Members can only self-assign unassigned tasks they created': 'Thành viên chỉ có thể tự nhận công việc chưa giao do mình tạo',
    'Members can only update or delete documents they uploaded': 'Thành viên chỉ có thể sửa hoặc xóa tài liệu do mình tải lên',
    'You cannot review your own submission': 'Bạn không thể tự duyệt bài nộp của chính mình',
    'A reviewer cannot approve or reject their own submission': 'Bạn không thể tự duyệt bài nộp của chính mình',
    'Task is already completed': 'Công việc đã hoàn thành',
    'A reason is required when requesting changes': 'Vui lòng nhập lý do khi yêu cầu chỉnh sửa',
    'A comment is required when requesting evidence supplement': 'Vui lòng nhập ghi chú khi yêu cầu bổ sung minh chứng',
    'At least one valid evidence item is required before approval': 'Cần đính kèm ít nhất một minh chứng hợp lệ trước khi duyệt',
    'Evidence is required before submitting this task result': 'Dự án yêu cầu đính kèm minh chứng khi nộp kết quả công việc',
    'Evidence cannot be submitted after this task is completed under the current policy': 'Chính sách dự án không cho phép nộp thêm minh chứng sau khi công việc đã hoàn thành',
    'The supplement deadline for this completed task has passed': 'Đã quá thời hạn bổ sung minh chứng cho công việc này',
    'Label name already exists in this project': 'Tên nhãn đã tồn tại trong dự án',
    'Column name already exists on this board': 'Tên cột đã tồn tại trên bảng Kanban',
    'Cannot delete a column that still contains tasks': 'Không thể xóa cột khi vẫn còn công việc bên trong',
    'Column not found': 'Không tìm thấy cột Kanban',
    'Board not found': 'Không tìm thấy bảng Kanban',
    'Task version conflict': 'Công việc đã được cập nhật ở nơi khác, vui lòng tải lại',
    'Comment version conflict': 'Bình luận đã được cập nhật ở nơi khác, vui lòng tải lại',
    'Document version conflict': 'Tài liệu đã được cập nhật ở nơi khác, vui lòng tải lại',
    'Invalid URL': 'Đường dẫn liên kết không hợp lệ',
    'Start date cannot be after due date': 'Ngày bắt đầu không được lớn hơn hạn hoàn thành',
    'Due date cannot be in the past': 'Hạn hoàn thành không được nhỏ hơn ngày hiện tại',
  };
  if (exact[msg]) return exact[msg];
  if (msg.startsWith('Dependency cycle detected:')) {
    return 'Phát hiện phụ thuộc vòng tròn giữa các công việc';
  }
  if (msg.startsWith('Prerequisite tasks not found in this project:')) {
    return 'Một số công việc tiền đề không tồn tại trong dự án';
  }
  if (msg.includes('not a valid assignee') || msg.includes('cannot be assigned')) {
    return 'Người được chọn không hợp lệ để giao công việc này';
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
  if (msg.includes('must be a string')) return 'Dữ liệu nhập vào phải là chuỗi ký tự';
  if (msg.includes('must be a boolean')) return 'Dữ liệu nhập vào phải là giá trị đúng/sai';
  if (msg.includes('must be an integer') || msg.includes('must be a number')) {
    return 'Dữ liệu nhập vào phải là số hợp lệ';
  }
  if (msg.includes('must be an array')) return 'Dữ liệu nhập vào phải là danh sách hợp lệ';
  if (msg.includes('must be one of the following values')) {
    return 'Giá trị lựa chọn không hợp lệ';
  }
  if (msg.includes('must be a valid ISO 8601 date string')) {
    return 'Định dạng thời gian không hợp lệ';
  }
  if (msg.includes('timed out')) return 'Dịch vụ phản hồi quá thời gian quy định';
  if (msg.includes('is unavailable')) return 'Dịch vụ hiện không khả dụng, vui lòng thử lại sau';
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
    if (
      exception instanceof MongoOperationTimeoutError ||
      (exception instanceof MongoServerError &&
        [50, 262].includes(Number(exception.code)))
    ) {
      return {
        status: HttpStatus.GATEWAY_TIMEOUT,
        message: 'Truy vấn cơ sở dữ liệu quá thời gian quy định',
      };
    }
    if (
      exception instanceof MongoNetworkError ||
      exception instanceof MongoServerSelectionError
    ) {
      return {
        status: HttpStatus.SERVICE_UNAVAILABLE,
        message: 'Cơ sở dữ liệu hiện không khả dụng',
      };
    }
    if (hasStringProperty(exception, 'name') && exception.name === 'CastError') {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Mã định danh không hợp lệ',
      };
    }
    if (
      hasStringProperty(exception, 'name') &&
      exception.name === 'ValidationError'
    ) {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: hasStringProperty(exception, 'message')
          ? translateErrorMessage(exception.message)
          : 'Dữ liệu đầu vào không hợp lệ',
      };
    }
    if (
      typeof exception === 'object' &&
      exception !== null &&
      'code' in exception &&
      exception.code === 11000
    ) {
      return {
        status: HttpStatus.CONFLICT,
        message: 'Tài nguyên đã tồn tại',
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
      let message = translateErrorMessage(exception.message);
      let detail: unknown = record.detail;

      if (Array.isArray(rawMessage)) {
        const translated = rawMessage.map((item) =>
          translateErrorMessage(String(item)),
        );
        message = translated.join(', ');
        detail = translated;
      } else if (typeof rawMessage === 'string') {
        message = translateErrorMessage(rawMessage);
      }

      const domainDetail: Record<string, unknown> = {};
      for (const key of [
        'code',
        'currentVersion',
        'blockers',
        'blockedByTaskIds',
        'completedDependentTaskIds',
      ] as const) {
        if (record[key] !== undefined) {
          domainDetail[key] = record[key];
        }
      }
      if (Object.keys(domainDetail).length > 0) {
        detail =
          detail !== undefined && typeof detail === 'object' && !Array.isArray(detail)
            ? { ...(detail as Record<string, unknown>), ...domainDetail }
            : domainDetail;
      }

      return { message, ...(detail !== undefined ? { detail } : {}) };
    }
    return { message: translateErrorMessage(exception.message) };
  }
}
