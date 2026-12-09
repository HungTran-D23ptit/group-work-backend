import { IsString, IsNotEmpty, IsOptional, IsBoolean, IsArray } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateRoleDto {
    @ApiProperty({ example: 'Điều phối hệ thống' })
    @IsString()
    @IsNotEmpty()
    name!: string;

    @ApiPropertyOptional({ example: 'support-admin' })
    @IsString()
    @IsOptional()
    code?: string;

    @ApiPropertyOptional({ example: 'Hỗ trợ quản lý tài khoản người dùng trên hệ thống' })
    @IsString()
    @IsOptional()
    description?: string;

    @ApiPropertyOptional({ example: true, default: true })
    @IsBoolean()
    @IsOptional()
    can_edit?: boolean;

    @ApiPropertyOptional({ example: true, default: true })
    @IsBoolean()
    @IsOptional()
    can_delete?: boolean;

    @ApiPropertyOptional({ example: ['66dfb3...'] })
    @IsArray()
    @IsOptional()
    permission_ids?: string[];
}

export class UpdateRoleDto {
    @ApiPropertyOptional({ example: 'Điều phối hệ thống' })
    @IsString()
    @IsOptional()
    name?: string;

    @ApiPropertyOptional({ example: 'support-admin' })
    @IsString()
    @IsOptional()
    code?: string;

    @ApiPropertyOptional({ example: 'Hỗ trợ quản lý tài khoản người dùng trên hệ thống' })
    @IsString()
    @IsOptional()
    description?: string;

    @ApiPropertyOptional({ example: true })
    @IsBoolean()
    @IsOptional()
    can_edit?: boolean;

    @ApiPropertyOptional({ example: true })
    @IsBoolean()
    @IsOptional()
    can_delete?: boolean;

    @ApiPropertyOptional({ example: ['66dfb3...'] })
    @IsArray()
    @IsOptional()
    permission_ids?: string[];
}

export class RoleQueryDto {
    @ApiPropertyOptional({ default: 1 })
    @Type(() => Number)
    @IsOptional()
    page?: number = 1;

    @ApiPropertyOptional({ default: 20 })
    @Type(() => Number)
    @IsOptional()
    limit?: number = 20;

    @ApiPropertyOptional({ example: 'admin' })
    @IsString()
    @IsOptional()
    keyword?: string;
}

