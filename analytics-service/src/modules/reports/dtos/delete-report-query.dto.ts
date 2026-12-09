import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class DeleteReportQueryDto {
  @ApiProperty({ minimum: 1, example: 1, description: 'Expected current draft revision' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  revision!: number;
}
