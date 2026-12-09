import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';

export class AuthResetPasswordDto {
    @ApiPropertyOptional({
        description: 'Mã OTP 6 số nhận được qua email',
        example: '482910',
    })
    @IsOptional()
    @IsString({ message: 'Mã OTP phải là chuỗi' })
    code?: string;

    @ApiPropertyOptional({
        description: 'Mã xác thực nhận được qua email (tương đương code)',
        example: '482910',
    })
    @IsOptional()
    @IsString({ message: 'Mã xác thực phải là chuỗi' })
    token?: string;

    @ApiProperty({
        description: 'Mật khẩu mới (tối thiểu 6 ký tự)',
        example: 'NewSecurePassword123@',
        minLength: 6,
    })
    @IsNotEmpty({ message: 'Mật khẩu mới không được để trống' })
    @MinLength(6, { message: 'Mật khẩu mới phải có tối thiểu 6 ký tự' })
    newPassword!: string;
}

