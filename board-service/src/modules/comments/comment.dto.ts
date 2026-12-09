import { ApiProperty, IntersectionType } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TaskVersionDto, Trim } from '../tasks/task.dto';

export class CreateCommentDto {
  @ApiProperty({ maxLength: 4000 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  content!: string;
}

export class UpdateCommentDto extends IntersectionType(CreateCommentDto, TaskVersionDto) {}
