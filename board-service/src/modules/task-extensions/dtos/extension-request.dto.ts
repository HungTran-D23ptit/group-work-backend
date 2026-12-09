import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { ExtensionDecision, ExtensionStatus } from '../schemas/extension-request.schema';

export class CreateExtensionRequestDto {
  @ApiProperty({ example: '2026-12-10T17:00:00+07:00', description: 'Hạn mới mong muốn (ISO 8601)' })
  @IsDateString({ strict: true })
  requestedDueDate!: string;

  @ApiProperty({ maxLength: 1000, example: 'Chờ API của nhóm Auth' })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;
}

export class DecideExtensionDto {
  @ApiProperty({ enum: ExtensionDecision })
  @IsEnum(ExtensionDecision)
  decision!: ExtensionDecision;

  @ApiPropertyOptional({ maxLength: 1000, description: 'Bắt buộc khi từ chối' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class ExtensionQueryDto {
  @ApiPropertyOptional({ enum: ExtensionStatus })
  @IsOptional()
  @IsEnum(ExtensionStatus)
  status?: ExtensionStatus;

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
