import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export enum EvidenceReviewDecision {
  APPROVED = 'APPROVED',
  NEEDS_SUPPLEMENT = 'NEEDS_SUPPLEMENT',
}

export class EvidenceReviewDto {
  @IsEnum(EvidenceReviewDecision)
  decision!: EvidenceReviewDecision;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}
