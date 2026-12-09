import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsMongoId, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { TaskVersionDto, Trim, WhenProvided } from '../tasks/task.dto';

class LabelColorDto {
  @ApiPropertyOptional({ example: '#3B82F6' })
  @WhenProvided()
  @Trim()
  @IsString()
  @Matches(/^#[0-9a-f]{6}$/i)
  color?: string;
}

export class CreateLabelDto extends LabelColorDto {
  @ApiProperty({ maxLength: 100 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;
}

export class UpdateLabelDto extends LabelColorDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @WhenProvided()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;
}

export class SetTaskLabelsDto extends TaskVersionDto {
  @ApiProperty({ type: [String], maxItems: 100, description: 'An empty array removes all labels' })
  @IsArray()
  @ArrayMaxSize(100)
  @IsMongoId({ each: true })
  labelIds!: string[];
}
