import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsMongoId,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { TaskPlacementDto, WhenProvided } from '../../tasks/task.dto';

export class TaskResultSubmitDto {
  @ApiProperty({ maxLength: 4000, example: 'Implemented the login API' })
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  summary!: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['https://github.com/org/repo/pull/12'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { each: true })
  links?: string[];

  @ApiPropertyOptional({
    type: [String],
    description: 'Evidence IDs already attached to this task',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsMongoId({ each: true })
  evidenceIds?: string[];

  @ApiPropertyOptional({ type: TaskPlacementDto, description: 'Destination selected in Kanban' })
  @WhenProvided()
  @IsObject()
  @ValidateNested()
  @Type(() => TaskPlacementDto)
  placement?: TaskPlacementDto;
}
