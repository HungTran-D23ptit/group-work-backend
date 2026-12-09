import { BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_UPLOAD_FILE_SIZE } from './file-types';

export const createFileUploadInterceptor = (
  allowedMimeTypes: ReadonlySet<string>,
  maxFileSize: number = MAX_UPLOAD_FILE_SIZE,
) =>
  FileInterceptor('file', {
    limits: { fileSize: maxFileSize },
    fileFilter: (_request, file, callback) => {
      if (!allowedMimeTypes.has(file.mimetype)) {
        callback(new BadRequestException('Unsupported file type'), false);
        return;
      }
      callback(null, true);
    },
  });
