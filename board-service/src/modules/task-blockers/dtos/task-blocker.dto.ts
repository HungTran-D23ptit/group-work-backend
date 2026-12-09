import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { BlockerStatus } from '../schemas/task-blocker.schema';

export class CreateBlockerDto {
  @ApiProperty({ maxLength: 200, example: 'Chưa có tài khoản server staging' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

export class ResolveBlockerDto {
  @ApiProperty({ maxLength: 2000, example: 'Đã được cấp tài khoản' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  resolution!: string;
}

export class BlockerQueryDto {
  @ApiPropertyOptional({ enum: BlockerStatus })
  @IsOptional()
  @IsEnum(BlockerStatus)
  status?: BlockerStatus;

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
