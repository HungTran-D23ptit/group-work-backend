import { faker } from '@faker-js/faker';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator';

export class AuthLoginDto {
    @ApiProperty({
        description: 'User email address',
        example: faker.internet.email(),
        format: 'email',
    })
    @IsEmail({}, { message: 'Email không đúng định dạng' })
    @IsNotEmpty({ message: 'Email không được để trống' })
    email!: string;

    @ApiProperty({
        description: 'User password (minimum 6 characters)',
        example: faker.internet.password({ length: 12 }),
        minLength: 6,
    })
    @IsString({ message: 'Mật khẩu phải là chuỗi' })
    @IsNotEmpty({ message: 'Mật khẩu không được để trống' })
    @MinLength(6, { message: 'Mật khẩu phải có tối thiểu 6 ký tự' })
    password!: string;
}
