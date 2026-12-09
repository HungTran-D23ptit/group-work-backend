import { IsString, MinLength } from 'class-validator';

export class RequirementEvidenceLinkDto {
  @IsString()
  @MinLength(1)
  taskId!: string;

  @IsString()
  @MinLength(1)
  evidenceId!: string;
}
