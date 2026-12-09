import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class UpdateReportDto {
  @ApiProperty({ minimum: 1, example: 1, description: 'Expected current draft revision for optimistic concurrency' })
  @IsInt()
  @Min(1)
  revision!: number;

  @ApiPropertyOptional({ minLength: 1, maxLength: 160, example: 'Updated draft title' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({ maxLength: 10000, example: 'Good progress on review tasks.' })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  ownerComment?: string;
}
