import { Injectable, NotFoundException } from '@nestjs/common';
import { createReadStream } from 'fs';
import { mkdir, rm, stat, writeFile } from 'fs/promises';
import { extname, join, resolve } from 'path';
import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import { MIME_EXTENSIONS } from './file-types';

export type StorageBucket = 'evidence' | 'documents';

export interface StoredFile {
  storageKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface StoredFileStream {
  stream: Readable;
  sizeBytes: number;
}

@Injectable()
export class FileStorageService {
  private readonly directories: Readonly<Record<StorageBucket, string>> = {
    evidence: resolve(
      process.env.EVIDENCE_STORAGE_DIR ||
        join(process.cwd(), 'uploads', 'evidence'),
    ),
    documents: resolve(
      process.env.DOCUMENT_STORAGE_DIR ||
        join(process.cwd(), 'uploads', 'documents'),
    ),
  };

  async save(
    bucket: StorageBucket,
    file: Express.Multer.File,
  ): Promise<StoredFile> {
    await mkdir(this.directories[bucket], { recursive: true });
    const extension =
      MIME_EXTENSIONS[file.mimetype] || extname(file.originalname);
    const storageKey = `${randomUUID()}${extension.toLowerCase()}`;
    await writeFile(this.resolvePath(bucket, storageKey), file.buffer, {
      flag: 'wx',
    });
    return {
      storageKey,
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    };
  }

  async open(
    bucket: StorageBucket,
    storageKey: string,
  ): Promise<StoredFileStream> {
    const filePath = this.resolvePath(bucket, storageKey);
    try {
      const fileStat = await stat(filePath);
      return { stream: createReadStream(filePath), sizeBytes: fileStat.size };
    } catch (error: unknown) {
      if (this.isMissingFile(error)) {
        throw new NotFoundException('The stored file is no longer available');
      }
      throw error;
    }
  }

  async remove(bucket: StorageBucket, storageKey: string): Promise<void> {
    await rm(this.resolvePath(bucket, storageKey), { force: true });
  }

  private resolvePath(bucket: StorageBucket, storageKey: string): string {
    if (!/^[a-f0-9-]{36}(?:\.[a-z0-9]{1,8})?$/i.test(storageKey)) {
      throw new NotFoundException('The stored file was not found');
    }
    return join(this.directories[bucket], storageKey);
  }

  private isMissingFile(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ENOENT'
    );
  }
}
