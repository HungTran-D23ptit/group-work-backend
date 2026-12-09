import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class RefreshReportDto {
  @ApiProperty({
    minimum: 1,
    example: 1,
    description: 'Expected current draft revision; refresh fails with 409 on stale revision or non-DRAFT report',
  })
  @IsInt()
  @Min(1)
  revision!: number;
}
