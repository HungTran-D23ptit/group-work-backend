import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { EvidencePolicyMode } from '../schemas/project.schema';

export class CreateProjectDto {
  @ApiProperty({ example: '6748e1a2b3c4d5e6f7a8b9c0' })
  @IsString()
  @IsNotEmpty({ message: 'workspaceId không được để trống' })
  workspaceId!: string;

  @ApiProperty({ example: 'Hệ thống Quản lý Nhóm Kanban' })
  @IsString()
  @IsNotEmpty({ message: 'Tên dự án không được để trống' })
  @MaxLength(150)
  name!: string;

  @ApiProperty({ example: 'PLN' })
  @IsString()
  @IsNotEmpty({ message: 'Mã định danh dự án không được để trống' })
  @MaxLength(16)
  identifier!: string;

  @ApiPropertyOptional({ example: 'Dự án xây dựng nền tảng quản lý công việc nhóm' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;
}

export class UpdateProjectDto {
  @ApiPropertyOptional({ example: 'Hệ thống Quản lý Nhóm v2' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  settings?: {
    enableCycles?: boolean;
    enableModules?: boolean;
    enableViews?: boolean;
    enablePages?: boolean;
    enableAnalytics?: boolean;
  };
}

export class UpdateProjectPoliciesDto {
  @ApiProperty({
    enum: ['OPTIONAL', 'BEFORE_APPROVAL', 'SUPPLEMENT_AFTER_APPROVAL'],
    example: 'BEFORE_APPROVAL',
  })
  @IsIn(['OPTIONAL', 'BEFORE_APPROVAL', 'SUPPLEMENT_AFTER_APPROVAL'])
  mode!: EvidencePolicyMode;

  @ApiPropertyOptional({ example: 24 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  supplementDeadlineHours?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  requireOwnerApproval?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowSelfApproval?: boolean;
}

