import { IsUrl } from 'class-validator';
import { EvidenceSubmitDto } from './evidence-submit.dto';

export class EvidenceLinkSubmitDto extends EvidenceSubmitDto {
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  url!: string;
}
