import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

export interface SendProjectInvitationParams {
  to: string;
  projectName: string;
  role: string;
  token: string;
  expiresAt: Date;
  inviterName?: string;
  inviterEmail?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: nodemailer.Transporter | null = null;
  private readonly mailFrom: string;
  private readonly frontendUrl: string;

  constructor() {
    const host = process.env.MAIL_HOST || 'smtp.gmail.com';
    const port = parseInt(process.env.MAIL_PORT || '587', 10);
    const secure = process.env.MAIL_SECURE === 'true';
    const user = process.env.MAIL_USERNAME || '';
    const pass = process.env.MAIL_PASSWORD || '';
    const rawFrom = process.env.MAIL_FROM || user || 'no-reply@ptit.edu.vn';
    this.mailFrom = rawFrom.includes('<')
      ? rawFrom
      : `"PTIT Groupwork" <${rawFrom}>`;
    this.frontendUrl = (
      process.env.FRONTEND_URL || 'http://localhost:5173'
    ).replace(/\/+$/, '');

    if (user && pass) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
      });
    }
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private formatExpiryVi(date: Date): string {
    const formatted = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour12: false,
    }).format(date);
    return `${formatted} (GMT+7)`;
  }

  private buildInvitationHtml(
    params: SendProjectInvitationParams,
    acceptUrl: string,
    expiryText: string,
  ): string {
    const safeProject = this.escapeHtml(params.projectName);
    const safeRole = this.escapeHtml(params.role);
    const safeExpiry = this.escapeHtml(expiryText);
    const safeEmail = this.escapeHtml(params.to);
    const safeAcceptUrl = this.escapeHtml(acceptUrl);
    const inviterLabel = params.inviterName
      ? params.inviterEmail
        ? `${this.escapeHtml(params.inviterName)} (${this.escapeHtml(params.inviterEmail)})`
        : this.escapeHtml(params.inviterName)
      : '';

    const introText = inviterLabel
      ? `<strong>${inviterLabel}</strong> đã mời bạn tham gia cộng tác trong dự án <strong>${safeProject}</strong> trên nền tảng <strong>PTIT Groupwork</strong>.`
      : `Bạn vừa nhận được lời mời tham gia cộng tác trong dự án <strong>${safeProject}</strong> trên nền tảng <strong>PTIT Groupwork</strong>.`;

    const inviterRow = inviterLabel
      ? `
                    <tr>
                      <td style="padding: 8px 0; color: #64748b; font-size: 13px; width: 130px; vertical-align: top;">Người mời</td>
                      <td style="padding: 8px 0; color: #0f172a; font-size: 13px; font-weight: 600;">${inviterLabel}</td>
                    </tr>`
      : '';

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lời mời tham gia dự án ${safeProject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; -webkit-font-smoothing: antialiased;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; color: transparent;">
    Bạn được mời tham gia dự án "${safeProject}" với vai trò ${safeRole}. Hiệu lực đến ${safeExpiry}.
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f1f5f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 580px; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
          <tr>
            <td style="padding: 28px 32px 20px 32px; border-bottom: 1px solid #f1f5f9;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="width: 36px; height: 36px; border-radius: 10px; background-color: #3f76ff; color: #ffffff; font-size: 15px; font-weight: 700; text-align: center; vertical-align: middle; letter-spacing: 0.5px;">
                    PG
                  </td>
                  <td style="padding-left: 12px; vertical-align: middle;">
                    <div style="font-size: 16px; font-weight: 700; color: #0f172a; line-height: 1.2;">PTIT Groupwork</div>
                    <div style="font-size: 12px; color: #64748b; line-height: 1.3; margin-top: 2px;">Nền tảng quản lý dự án &amp; làm việc nhóm</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding: 28px 32px 32px 32px;">
              <h1 style="margin: 0 0 12px 0; font-size: 22px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                Lời mời tham gia dự án
              </h1>
              <p style="margin: 0 0 22px 0; font-size: 14px; line-height: 1.65; color: #334155;">
                Xin chào,<br /><br />
                ${introText}
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 16px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td style="padding: 8px 0; color: #64748b; font-size: 13px; width: 130px; vertical-align: top;">Dự án</td>
                        <td style="padding: 8px 0; color: #0f172a; font-size: 14px; font-weight: 700;">${safeProject}</td>
                      </tr>
                      <tr>
                        <td style="padding: 8px 0; color: #64748b; font-size: 13px; width: 130px; vertical-align: middle;">Vai trò được gán</td>
                        <td style="padding: 8px 0;">
                          <span style="display: inline-block; padding: 3px 10px; border-radius: 999px; background-color: #eff6ff; border: 1px solid #bfdbfe; color: #1d4ed8; font-size: 12px; font-weight: 600;">
                            ${safeRole}
                          </span>
                        </td>
                      </tr>${inviterRow}
                      <tr>
                        <td style="padding: 8px 0; color: #64748b; font-size: 13px; width: 130px; vertical-align: top;">Hiệu lực lời mời</td>
                        <td style="padding: 8px 0; color: #0f172a; font-size: 13px; font-weight: 600;">Đến ${safeExpiry}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom: 22px;">
                <tr>
                  <td align="center">
                    <a href="${safeAcceptUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 13px 28px; background-color: #3f76ff; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 10px;">
                      Chấp nhận lời mời
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 14px 0; font-size: 12px; line-height: 1.6; color: #64748b;">
                Nếu nút phía trên không hoạt động, bạn có thể mở trực tiếp liên kết sau:<br />
                <a href="${safeAcceptUrl}" target="_blank" rel="noopener noreferrer" style="color: #3f76ff; word-break: break-all;">${safeAcceptUrl}</a>
              </p>

              <p style="margin: 0; font-size: 12px; line-height: 1.6; color: #64748b;">
                <strong>Lưu ý:</strong> Nếu chưa có tài khoản, bạn chỉ cần bấm nút trên rồi chọn <strong>Đăng ký</strong> bằng đúng email <strong>${safeEmail}</strong> — hệ thống sẽ tự động thêm bạn vào dự án ngay sau khi tạo tài khoản.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding: 18px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center;">
              <p style="margin: 0 0 6px 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                Nếu bạn không mong đợi lời mời này, bạn có thể an toàn bỏ qua email này.
              </p>
              <p style="margin: 0; font-size: 11px; color: #94a3b8;">
                © ${new Date().getFullYear()} PTIT Groupwork · Email được gửi tự động, vui lòng không phản hồi.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  }

  async sendProjectInvitation(
    params: SendProjectInvitationParams,
  ): Promise<boolean> {
    if (!this.transporter) {
      this.logger.log(
        `Invitation email queued (SMTP not configured) for ${params.to} to project "${params.projectName}"`,
      );
      return false;
    }

    const expiryText = this.formatExpiryVi(params.expiresAt);
    const acceptUrl = `${this.frontendUrl}/projects/home?inviteToken=${encodeURIComponent(params.token)}`;
    const html = this.buildInvitationHtml(params, acceptUrl, expiryText);
    const text = [
      `PTIT Groupwork - Lời mời tham gia dự án`,
      ``,
      `Bạn được mời tham gia dự án "${params.projectName}" với vai trò ${params.role}.`,
      params.inviterName
        ? `Người mời: ${params.inviterName}${params.inviterEmail ? ` (${params.inviterEmail})` : ''}`
        : null,
      `Hiệu lực lời mời: Đến ${expiryText}`,
      ``,
      `Chấp nhận lời mời tại: ${acceptUrl}`,
      ``,
      `Lưu ý: Nếu chưa có tài khoản, hãy mở liên kết trên và chọn Đăng ký bằng đúng email ${params.to} để tự động tham gia dự án.`,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    try {
      await this.transporter.sendMail({
        from: this.mailFrom,
        to: params.to,
        subject: `[PTIT Groupwork] Lời mời tham gia dự án "${params.projectName}"`,
        text,
        html,
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `Failed to send invitation email to ${params.to}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}

