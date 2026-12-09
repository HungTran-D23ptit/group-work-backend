import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TaskVersionDto, Trim, WhenProvided } from './task.dto';

export class CreateChecklistItemDto extends TaskVersionDto {
  @ApiProperty({ maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;
}

export class UpdateChecklistItemDto extends TaskVersionDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @WhenProvided()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @WhenProvided()
  @IsBoolean()
  completed?: boolean;
}
