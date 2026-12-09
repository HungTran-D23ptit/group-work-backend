import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateProjectRoleDto {
  @ApiProperty({ example: 'QA Reviewer' })
  @IsString()
  @IsNotEmpty({ message: 'Tên vai trò dự án không được để trống' })
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ example: 'qa-reviewer' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  code?: string;

  @ApiPropertyOptional({ example: 'Kiểm thử và duyệt minh chứng công việc' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ enum: ['MEMBER', 'VIEWER'], default: 'MEMBER' })
  @IsOptional()
  @IsIn(['MEMBER', 'VIEWER'])
  baseRole?: 'MEMBER' | 'VIEWER';

  @ApiProperty({
    type: [String],
    example: ['project.read', 'task.read', 'evidence.review'],
  })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissions!: string[];
}

export class UpdateProjectRoleDto {
  @ApiPropertyOptional({ example: 'Senior QA Reviewer' })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Tên vai trò dự án không được để trống' })
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ example: 'Duyệt minh chứng và kết quả công việc' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ enum: ['MEMBER', 'VIEWER'] })
  @IsOptional()
  @IsIn(['MEMBER', 'VIEWER'])
  baseRole?: 'MEMBER' | 'VIEWER';

  @ApiPropertyOptional({
    type: [String],
    example: ['project.read', 'task.read', 'evidence.review', 'result.review'],
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissions?: string[];
}

