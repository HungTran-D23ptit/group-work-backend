import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty } from 'class-validator';

export class AuthForgotPasswordDto {
    @ApiProperty({
        description: 'Email tài khoản cần đặt lại mật khẩu',
        example: 'admin@ptit.edu.vn',
        format: 'email',
    })
    @IsEmail({}, { message: 'Email không đúng định dạng' })
    @IsNotEmpty({ message: 'Email không được để trống' })
    email!: string;
}

