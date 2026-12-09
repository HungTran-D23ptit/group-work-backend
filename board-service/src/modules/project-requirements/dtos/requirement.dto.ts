import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { REQUIREMENT_PRIORITIES, RequirementPriority } from '../schemas/requirement.schema';

export class CreateRequirementDto {
  @ApiProperty({ maxLength: 200, example: 'Người dùng đăng nhập bằng email PTIT' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: REQUIREMENT_PRIORITIES, default: 'NONE' })
  @IsOptional()
  @IsIn(REQUIREMENT_PRIORITIES)
  priority?: RequirementPriority;
}

export class UpdateRequirementDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ maxLength: 5000, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: REQUIREMENT_PRIORITIES })
  @IsOptional()
  @IsIn(REQUIREMENT_PRIORITIES)
  priority?: RequirementPriority;
}

export class RequirementQueryDto {
  @ApiPropertyOptional({ description: 'Tìm theo mã hoặc tiêu đề' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: REQUIREMENT_PRIORITIES })
  @IsOptional()
  @IsIn(REQUIREMENT_PRIORITIES)
  priority?: RequirementPriority;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
