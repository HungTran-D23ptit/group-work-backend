import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class AuthChangePasswordDto {
    @ApiProperty({
        description: 'Mật khẩu hiện tại',
        example: 'Admin123@',
    })
    @IsNotEmpty({ message: 'Mật khẩu hiện tại không được để trống' })
    @IsString()
    oldPassword!: string;

    @ApiProperty({
        description: 'Mật khẩu mới (tối thiểu 6 ký tự)',
        example: 'NewPassword123@',
        minLength: 6,
    })
    @IsNotEmpty({ message: 'Mật khẩu mới không được để trống' })
    @MinLength(6, { message: 'Mật khẩu mới phải có tối thiểu 6 ký tự' })
    newPassword!: string;
}

