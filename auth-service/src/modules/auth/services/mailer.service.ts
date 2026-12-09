import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailerService {
    private readonly logger = new Logger(MailerService.name);
    private readonly transporter: nodemailer.Transporter | null = null;

    constructor() {
        if (process.env.MAIL_HOST && process.env.MAIL_USERNAME && process.env.MAIL_PASSWORD) {
            this.transporter = nodemailer.createTransport({
                host: process.env.MAIL_HOST,
                port: parseInt(process.env.MAIL_PORT || '587', 10),
                secure: process.env.MAIL_SECURE === 'true',
                auth: {
                    user: process.env.MAIL_USERNAME,
                    pass: process.env.MAIL_PASSWORD,
                },
                tls: {
                    rejectUnauthorized: false,
                },
            });
        }
    }

    async sendPasswordResetEmail(
        email: string,
        name: string,
        code: string,
        expiredMinutes: number,
    ): Promise<boolean> {
        const resetUrl =
            process.env.FRONTEND_RESET_URL ||
            `http://localhost:5173/reset-password?code=${code}&email=${encodeURIComponent(email)}`;

        if (this.transporter) {
            try {
                await this.transporter.sendMail({
                    from: process.env.MAIL_FROM || process.env.MAIL_USERNAME,
                    to: email,
                    subject: '[PTIT Groupwork] Mã xác thực đặt lại mật khẩu',
                    html: `
                        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px;">
                          <h2 style="color: #3f76ff; margin-top: 0;">Đặt lại mật khẩu tài khoản</h2>
                          <p>Xin chào <strong>${name}</strong>,</p>
                          <p>Bạn vừa yêu cầu đặt lại mật khẩu. Vui lòng sử dụng mã OTP dưới đây để xác thực:</p>
                          <div style="background: #f1f5f9; padding: 16px; text-align: center; border-radius: 6px; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #0f172a; margin: 20px 0;">
                            ${code}
                          </div>
                          <p>Hoặc truy cập đường dẫn: <a href="${resetUrl}">${resetUrl}</a></p>
                          <p style="color: #64748b; font-size: 13px;">Mã xác thực có hiệu lực trong vòng <strong>${expiredMinutes} phút</strong>. Nếu không phải bạn yêu cầu, vui lòng bỏ qua email này.</p>
                        </div>
                    `,
                });
                this.logger.log(`Sent password reset email via SMTP to ${email}`);
                return true;
            } catch (err: any) {
                this.logger.error(`Failed to send SMTP email to ${email}: ${err.message}`);
            }
        }

        this.logger.log(`======================================================`);
        this.logger.log(`[EMAIL DISPATCH] Đặt lại mật khẩu tài khoản`);
        this.logger.log(`Người nhận: ${email} (${name})`);
        this.logger.log(`Mã OTP xác thực: ${code}`);
        this.logger.log(`Đường dẫn khôi phục: ${resetUrl}`);
        this.logger.log(`Thời hạn hiệu lực: ${expiredMinutes} phút`);
        this.logger.log(`======================================================`);

        return true;
    }
}

