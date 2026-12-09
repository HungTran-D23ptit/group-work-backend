import { PartialType } from '@nestjs/swagger';
import { DocumentUploadDto } from './document-upload.dto';

export class DocumentUpdateDto extends PartialType(DocumentUploadDto) {}
