import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RequirementAcceptanceDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}
