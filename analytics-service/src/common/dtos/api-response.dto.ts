import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export abstract class ApiBaseResponseDto {
  @ApiProperty({ description: 'HTTP status code', example: 200 })
  status!: number;

  @ApiProperty({ description: 'Indicates request success', example: true })
  success!: boolean;

  @ApiProperty({ description: 'Response message', example: 'OK' })
  message!: string;
}

export class ApiErrorResponseDto {
  @ApiProperty({ example: 400 })
  status!: number;

  @ApiProperty({ example: false })
  success!: boolean;

  @ApiProperty({ example: 'Validation failed' })
  message!: string;

  @ApiProperty({ required: false })
  detail?: unknown;
}

export function SwaggerResponse<TModel>(model: new () => TModel) {
  class WrappedResponseDto extends ApiBaseResponseDto {
    @ApiProperty({ type: () => model, description: 'Response payload' })
    @Type(() => model)
    data!: TModel;
  }

  Object.defineProperty(WrappedResponseDto, 'name', {
    value: `${model.name}Envelope`,
  });

  return WrappedResponseDto;
}

export function SwaggerArrayResponse<TModel>(model: new () => TModel) {
  class WrappedArrayResponseDto extends ApiBaseResponseDto {
    @ApiProperty({ type: () => model, isArray: true, description: 'Response array payload' })
    @Type(() => model)
    data!: TModel[];
  }

  Object.defineProperty(WrappedArrayResponseDto, 'name', {
    value: `${model.name}ArrayEnvelope`,
  });

  return WrappedArrayResponseDto;
}
