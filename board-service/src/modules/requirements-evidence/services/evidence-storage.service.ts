import { Injectable } from '@nestjs/common';
import {
  FileStorageService,
  StoredFile,
  StoredFileStream,
} from '../../../common/storage/file-storage.service';

export type StoredEvidenceFile = StoredFile;

export type EvidenceFileStream = StoredFileStream;

export interface EvidenceFileLocation {
  storageKey: string;
  documentId: string | null;
}

@Injectable()
export class EvidenceStorageService {
  constructor(private readonly fileStorage: FileStorageService) {}

  save(file: Express.Multer.File): Promise<StoredEvidenceFile> {
    return this.fileStorage.save('evidence', file);
  }

  open(location: EvidenceFileLocation): Promise<EvidenceFileStream> {
    return this.fileStorage.open(
      location.documentId ? 'documents' : 'evidence',
      location.storageKey,
    );
  }

  async remove(storageKey: string): Promise<void> {
    await this.fileStorage.remove('evidence', storageKey);
  }
}
