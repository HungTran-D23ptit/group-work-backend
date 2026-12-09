import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsString, MaxLength, MinLength } from 'class-validator';

export const MAX_PREREQUISITES = 20;

export class SetDependenciesDto {
  @ApiProperty({
    type: [String],
    maxItems: MAX_PREREQUISITES,
    description: 'Danh sách ID task tiền đề (thay thế toàn bộ). Mảng rỗng = bỏ hết phụ thuộc.',
    example: ['6748e1a2b3c4d5e6f7a8b9c0'],
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(MAX_PREREQUISITES)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(120, { each: true })
  prerequisiteTaskIds!: string[];
}
