export const PROJECT_PERMISSION = {
  PROJECT_READ: 'project.read',
  PROJECT_UPDATE: 'project.update',
  PROJECT_CLOSE: 'project.close',
  PROJECT_POLICY_MANAGE: 'project.policy.manage',

  MEMBER_LIST: 'member.list',
  MEMBER_INVITE: 'member.invite',
  MEMBER_ROLE_ASSIGN: 'member.role.assign',
  MEMBER_REMOVE: 'member.remove',
  PROJECT_ROLE_MANAGE: 'project_role.manage',

  TASK_READ: 'task.read',
  TASK_CREATE: 'task.create',
  TASK_UPDATE: 'task.update',
  TASK_DELETE: 'task.delete',
  TASK_REOPEN: 'task.reopen',
  TASK_COMMENT: 'task.comment',
  KANBAN_MANAGE: 'kanban.manage',
  LABEL_MANAGE: 'label.manage',

  REQUIREMENT_MANAGE: 'requirement.manage',
  EVIDENCE_SUBMIT: 'evidence.submit',
  EVIDENCE_REVIEW: 'evidence.review',
  RESULT_SUBMIT: 'result.submit',
  RESULT_REVIEW: 'result.review',

  DOCUMENT_READ: 'document.read',
  DOCUMENT_UPLOAD: 'document.upload',
  DOCUMENT_DELETE: 'document.delete',

  ACTIVITY_READ: 'activity.read',
  ANALYTICS_READ: 'analytics.read',
  REPORT_READ: 'report.read',
  REPORT_READ_MEMBER: 'report.read.member',
  REPORT_MANAGE: 'report.manage',
} as const;

export type ProjectPermissionCode =
  (typeof PROJECT_PERMISSION)[keyof typeof PROJECT_PERMISSION];

export interface ProjectPermissionItem {
  code: ProjectPermissionCode;
  name: string;
  description: string;
}

export interface ProjectPermissionGroup {
  code: string;
  name: string;
  position: number;
  permissions: ProjectPermissionItem[];
}

export const PROJECT_PERMISSION_GROUPS: ProjectPermissionGroup[] = [
  {
    code: 'project-settings',
    name: 'Dự án & Chính sách',
    position: 1,
    permissions: [
      {
        code: PROJECT_PERMISSION.PROJECT_READ,
        name: 'Xem dự án',
        description: 'Xem thông tin chung và cài đặt của dự án',
      },
      {
        code: PROJECT_PERMISSION.PROJECT_UPDATE,
        name: 'Cập nhật dự án',
        description: 'Chỉnh sửa tên, mô tả và cài đặt tính năng của dự án',
      },
      {
        code: PROJECT_PERMISSION.PROJECT_CLOSE,
        name: 'Đóng / Mở lại dự án',
        description: 'Chuyển dự án sang chế độ chỉ đọc hoặc mở lại dự án',
      },
      {
        code: PROJECT_PERMISSION.PROJECT_POLICY_MANAGE,
        name: 'Quản lý chính sách',
        description: 'Cấu hình chính sách duyệt task và yêu cầu minh chứng',
      },
    ],
  },
  {
    code: 'project-members',
    name: 'Thành viên, Lời mời & Vai trò dự án',
    position: 2,
    permissions: [
      {
        code: PROJECT_PERMISSION.MEMBER_LIST,
        name: 'Xem thành viên',
        description: 'Xem danh sách thành viên và vai trò trong dự án',
      },
      {
        code: PROJECT_PERMISSION.MEMBER_INVITE,
        name: 'Quản lý lời mời',
        description: 'Gửi lời mời qua email, xem danh sách, gửi lại và thu hồi lời mời',
      },
      {
        code: PROJECT_PERMISSION.MEMBER_ROLE_ASSIGN,
        name: 'Gán vai trò thành viên',
        description: 'Thay đổi vai trò của các thành viên trong dự án',
      },
      {
        code: PROJECT_PERMISSION.MEMBER_REMOVE,
        name: 'Loại thành viên',
        description: 'Loại thành viên ra khỏi dự án',
      },
      {
        code: PROJECT_PERMISSION.PROJECT_ROLE_MANAGE,
        name: 'Quản lý vai trò dự án',
        description: 'Tạo, chỉnh sửa, xóa vai trò tùy chỉnh và gắn quyền cho vai trò trong dự án',
      },
    ],
  },
  {
    code: 'work-board',
    name: 'Công việc & Bảng Kanban',
    position: 3,
    permissions: [
      {
        code: PROJECT_PERMISSION.TASK_READ,
        name: 'Xem công việc & Kanban',
        description: 'Xem danh sách công việc, bảng Kanban, lịch và tiến độ',
      },
      {
        code: PROJECT_PERMISSION.TASK_CREATE,
        name: 'Tạo công việc',
        description: 'Tạo mới công việc trong dự án',
      },
      {
        code: PROJECT_PERMISSION.TASK_UPDATE,
        name: 'Cập nhật công việc',
        description: 'Chỉnh sửa thông tin, checklist, di chuyển thẻ và bàn giao công việc',
      },
      {
        code: PROJECT_PERMISSION.TASK_DELETE,
        name: 'Xóa công việc',
        description: 'Xóa công việc khỏi dự án',
      },
      {
        code: PROJECT_PERMISSION.TASK_REOPEN,
        name: 'Mở lại công việc',
        description: 'Mở lại công việc đã hoàn thành',
      },
      {
        code: PROJECT_PERMISSION.TASK_COMMENT,
        name: 'Bình luận công việc',
        description: 'Thêm, sửa và xóa bình luận của bản thân trên công việc',
      },
      {
        code: PROJECT_PERMISSION.KANBAN_MANAGE,
        name: 'Quản lý cột Kanban',
        description: 'Tạo, đổi tên, sắp xếp lại và xóa cột trên bảng Kanban',
      },
      {
        code: PROJECT_PERMISSION.LABEL_MANAGE,
        name: 'Quản lý nhãn dự án',
        description: 'Tạo, sửa và xóa danh mục nhãn của dự án',
      },
    ],
  },
  {
    code: 'work-review',
    name: 'Yêu cầu, Minh chứng & Duyệt kết quả',
    position: 4,
    permissions: [
      {
        code: PROJECT_PERMISSION.REQUIREMENT_MANAGE,
        name: 'Quản lý yêu cầu dự án',
        description: 'Tạo, sửa, xóa và xác nhận hoàn thành yêu cầu dự án',
      },
      {
        code: PROJECT_PERMISSION.EVIDENCE_SUBMIT,
        name: 'Nộp minh chứng',
        description: 'Tải lên, liên kết, chỉnh sửa và thu hồi minh chứng',
      },
      {
        code: PROJECT_PERMISSION.EVIDENCE_REVIEW,
        name: 'Duyệt minh chứng',
        description: 'Phê duyệt hoặc yêu cầu bổ sung minh chứng',
      },
      {
        code: PROJECT_PERMISSION.RESULT_SUBMIT,
        name: 'Nộp kết quả công việc',
        description: 'Nộp kết quả hoàn thành công việc để chờ duyệt',
      },
      {
        code: PROJECT_PERMISSION.RESULT_REVIEW,
        name: 'Duyệt kết quả & gia hạn',
        description: 'Duyệt kết quả công việc và quyết định yêu cầu gia hạn hạn chót',
      },
    ],
  },
  {
    code: 'work-documents',
    name: 'Thư viện tài liệu',
    position: 5,
    permissions: [
      {
        code: PROJECT_PERMISSION.DOCUMENT_READ,
        name: 'Xem & tải tài liệu',
        description: 'Xem danh sách, chi tiết và tải xuống tài liệu của dự án',
      },
      {
        code: PROJECT_PERMISSION.DOCUMENT_UPLOAD,
        name: 'Tải lên & sửa tài liệu',
        description: 'Tải lên tài liệu mới và cập nhật phiên bản tài liệu',
      },
      {
        code: PROJECT_PERMISSION.DOCUMENT_DELETE,
        name: 'Xóa tài liệu',
        description: 'Xóa tài liệu khỏi thư viện dự án',
      },
    ],
  },
  {
    code: 'analytics-activity',
    name: 'Báo cáo, Phân tích & Nhật ký',
    position: 6,
    permissions: [
      {
        code: PROJECT_PERMISSION.ACTIVITY_READ,
        name: 'Xem nhật ký hoạt động',
        description: 'Xem lịch sử hoạt động của dự án',
      },
      {
        code: PROJECT_PERMISSION.ANALYTICS_READ,
        name: 'Xem thống kê & phân tích',
        description: 'Xem bảng tổng quan, phân tích tiến độ và khối lượng công việc',
      },
      {
        code: PROJECT_PERMISSION.REPORT_READ,
        name: 'Xem & xuất báo cáo',
        description: 'Xem báo cáo đã công bố/được chia sẻ và xuất file',
      },
      {
        code: PROJECT_PERMISSION.REPORT_READ_MEMBER,
        name: 'Xem báo cáo cá nhân thành viên khác',
        description: 'Xem và xuất báo cáo cá nhân đã công bố của mọi thành viên trong dự án',
      },
      {
        code: PROJECT_PERMISSION.REPORT_MANAGE,
        name: 'Quản lý & công bố báo cáo',
        description: 'Tạo, làm mới, chỉnh sửa, chốt và công bố báo cáo dự án',
      },
    ],
  },
];

export const ALL_PROJECT_PERMISSIONS: ProjectPermissionCode[] =
  Object.values(PROJECT_PERMISSION);

export const VALID_PROJECT_PERMISSION_SET = new Set<string>(
  ALL_PROJECT_PERMISSIONS,
);

export const DEFAULT_OWNER_PERMISSIONS: ProjectPermissionCode[] = [
  ...ALL_PROJECT_PERMISSIONS,
];

export const DEFAULT_MEMBER_PERMISSIONS: ProjectPermissionCode[] = [
  PROJECT_PERMISSION.PROJECT_READ,
  PROJECT_PERMISSION.MEMBER_LIST,
  PROJECT_PERMISSION.TASK_READ,
  PROJECT_PERMISSION.TASK_CREATE,
  PROJECT_PERMISSION.TASK_UPDATE,
  PROJECT_PERMISSION.TASK_COMMENT,
  PROJECT_PERMISSION.EVIDENCE_SUBMIT,
  PROJECT_PERMISSION.RESULT_SUBMIT,
  PROJECT_PERMISSION.DOCUMENT_READ,
  PROJECT_PERMISSION.DOCUMENT_UPLOAD,
  PROJECT_PERMISSION.ACTIVITY_READ,
  PROJECT_PERMISSION.ANALYTICS_READ,
  PROJECT_PERMISSION.REPORT_READ,
];

export const DEFAULT_VIEWER_PERMISSIONS: ProjectPermissionCode[] = [
  PROJECT_PERMISSION.PROJECT_READ,
  PROJECT_PERMISSION.MEMBER_LIST,
  PROJECT_PERMISSION.TASK_READ,
  PROJECT_PERMISSION.DOCUMENT_READ,
  PROJECT_PERMISSION.ACTIVITY_READ,
  PROJECT_PERMISSION.ANALYTICS_READ,
  PROJECT_PERMISSION.REPORT_READ,
];

export function getDefaultPermissionsForBaseRole(
  role: 'OWNER' | 'MEMBER' | 'VIEWER',
): ProjectPermissionCode[] {
  if (role === 'OWNER') return [...DEFAULT_OWNER_PERMISSIONS];
  if (role === 'MEMBER') return [...DEFAULT_MEMBER_PERMISSIONS];
  return [...DEFAULT_VIEWER_PERMISSIONS];
}

