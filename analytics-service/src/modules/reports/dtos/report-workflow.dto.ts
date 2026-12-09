import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsInt, IsString, MaxLength, Min } from 'class-validator';

export class ReportRevisionDto {
  @ApiProperty({ minimum: 1, example: 3, description: 'Expected current report revision for optimistic concurrency' })
  @IsInt()
  @Min(1)
  revision!: number;
}

export class MemberCommentDto extends ReportRevisionDto {
  @ApiProperty({ maxLength: 4000, example: 'Hoàn thành tốt phần API, cần chủ động báo tiến độ sớm hơn.' })
  @IsString()
  @MaxLength(4000)
  content!: string;
}

export class ShareReportDto extends ReportRevisionDto {
  @ApiProperty({ type: [String], maxItems: 50, example: ['user-2', 'user-3'] })
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  viewerIds!: string[];
}

export class ReportShareResultDto {
  @ApiProperty({ example: '6748e1a2b3c4d5e6f7a8b9c0' })
  id!: string;

  @ApiProperty({ example: 5 })
  revision!: number;

  @ApiProperty({ type: [String], example: ['user-2'] })
  viewerGrants!: string[];
}

export class ReportStatusTransitionResultDto {
  @ApiProperty({ example: '6748e1a2b3c4d5e6f7a8b9c0' })
  id!: string;

  @ApiProperty({ enum: ['DRAFT', 'FINALIZED', 'PUBLISHED'], example: 'FINALIZED' })
  status!: string;

  @ApiProperty({ example: 4 })
  revision!: number;

  @ApiProperty({ required: false, nullable: true, example: '2026-11-30T08:00:00.000Z' })
  finalizedAt?: string | null;

  @ApiProperty({ required: false, nullable: true, example: null })
  publishedAt?: string | null;
}

export class MemberCommentItemDto {
  @ApiProperty({ example: 'user-1' })
  memberId!: string;

  @ApiProperty({ example: 'Hoàn thành tốt phần API.' })
  content!: string;

  @ApiProperty({ example: 'owner-1' })
  updatedBy!: string;

  @ApiProperty({ example: '2026-11-30T08:00:00.000Z' })
  updatedAt!: string;
}

export class MemberCommentResultDto {
  @ApiProperty({ example: '6748e1a2b3c4d5e6f7a8b9c0' })
  id!: string;

  @ApiProperty({ example: 3 })
  revision!: number;

  @ApiProperty({ type: [MemberCommentItemDto] })
  memberComments!: MemberCommentItemDto[];
}
