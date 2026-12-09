import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export abstract class ApiBaseResponseDto {
    @ApiProperty({ description: 'HTTP Status code', example: 200 })
    status: number;

    @ApiProperty({ description: 'Indicates request success', example: true })
    success: boolean;

    @ApiProperty({ description: 'Response message', example: 'OK' })
    message: string;
}

export abstract class ApiResponseDto<T> extends ApiBaseResponseDto {
    abstract data: T;
}

export class SwaggerGenericResponse extends ApiBaseResponseDto {}

export function SwaggerResponse<TModel>(model: new () => TModel) {
    class SwaggerResponseType extends ApiResponseDto<TModel> {
        @ApiProperty({
            type: () => model,
            description: 'Response data',
        })
        @Type(() => model)
        data: TModel;
    }

    Object.defineProperty(SwaggerResponseType, 'name', {
        value: `${model.name}Response`,
    });

    return SwaggerResponseType;
}

export function SwaggerArrayResponse<TModel>(model: new () => TModel) {
    class SwaggerResponseType extends ApiResponseDto<TModel[]> {
        @ApiProperty({ type: () => model, isArray: true })
        @Type(() => model)
        data: TModel[];
    }

    Object.defineProperty(SwaggerResponseType, 'name', {
        value: `${model.name}ArrayResponse`,
    });

    return SwaggerResponseType;
}

export class PaginationMetaDto {
    @ApiProperty({ example: 1 })
    page: number;

    @ApiProperty({ example: 10 })
    limit: number;

    @ApiProperty({ example: 100 })
    total: number;

    @ApiProperty({ example: 10 })
    totalPages: number;

    @ApiProperty({ example: true })
    hasNextPage: boolean;

    @ApiProperty({ example: false })
    hasPreviousPage: boolean;
}

export function SwaggerPaginatedResponse<TModel>(model: new () => TModel) {
    class PaginatedResultDto {
        @ApiProperty({ isArray: true, type: () => model })
        @Type(() => model)
        items: TModel[];

        @ApiProperty({ type: () => PaginationMetaDto })
        @Type(() => PaginationMetaDto)
        meta: PaginationMetaDto;
    }

    class SwaggerResponseType extends ApiResponseDto<PaginatedResultDto> {
        @ApiProperty({
            type: () => PaginatedResultDto,
            description: 'Paginated response data',
        })
        @Type(() => PaginatedResultDto)
        data: PaginatedResultDto;
    }

    Object.defineProperty(PaginatedResultDto, 'name', {
        value: `${model.name}PaginatedResult`,
    });

    Object.defineProperty(SwaggerResponseType, 'name', {
        value: `${model.name}PaginatedResponse`,
    });

    return SwaggerResponseType;
}
