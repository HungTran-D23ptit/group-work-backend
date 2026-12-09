import {
  BadRequestException,
  Injectable,
  StreamableFile,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, SortOrder } from 'mongoose';
import { Paginated } from '../../../common/interfaces/api-response.interface';
import { FileStorageService } from '../../../common/storage/file-storage.service';
import {
  escapeRegex,
  resolvePage,
  toPage,
} from '../../../common/utils/pagination';
import { DocumentQueryDto } from '../dtos/document-query.dto';
import { ProjectDocumentEntity } from '../schemas/project-document.schema';
import {
  DocumentRecordService,
  DocumentResponse,
} from './document-record.service';

@Injectable()
export class DocumentQueryService {
  constructor(
    @InjectModel(ProjectDocumentEntity.name)
    private readonly documentModel: Model<ProjectDocumentEntity>,
    private readonly recordService: DocumentRecordService,
    private readonly fileStorage: FileStorageService,
  ) {}

  async findMany(
    projectId: string,
    query: DocumentQueryDto,
  ): Promise<Paginated<DocumentResponse>> {
    const filter = this.buildFilter(projectId, query);
    const direction: SortOrder = query.order === 'asc' ? 1 : -1;
    const sort: Record<string, SortOrder> = {
      [query.sortBy]: direction,
      _id: direction,
    };

    const page = resolvePage(query);
    const [documents, total] = await Promise.all([
      this.documentModel
        .find(filter)
        .sort(sort)
        .skip(page.skip)
        .limit(page.limit)
        .exec(),
      this.documentModel.countDocuments(filter).exec(),
    ]);
    return toPage(documents, total, page, (document) =>
      this.recordService.toResponse(document),
    );
  }

  async findOne(
    projectId: string,
    documentId: string,
  ): Promise<DocumentResponse> {
    return this.recordService.toResponse(
      await this.recordService.getDocument(projectId, documentId),
    );
  }

  async openFile(
    projectId: string,
    documentId: string,
  ): Promise<StreamableFile> {
    const document = await this.recordService.getDocument(
      projectId,
      documentId,
    );
    const file = await this.fileStorage.open('documents', document.storageKey);
    const safeName = encodeURIComponent(
      document.originalName.replace(/[\r\n"]/g, ''),
    );
    return new StreamableFile(file.stream, {
      type: document.mimeType,
      length: file.sizeBytes,
      disposition: `attachment; filename*=UTF-8''${safeName}`,
    });
  }

  private buildFilter(
    projectId: string,
    query: DocumentQueryDto,
  ): FilterQuery<ProjectDocumentEntity> {
    if (
      query.uploadedFrom &&
      query.uploadedTo &&
      new Date(query.uploadedFrom) > new Date(query.uploadedTo)
    ) {
      throw new BadRequestException(
        'uploadedFrom must be earlier than or equal to uploadedTo',
      );
    }

    const filter: FilterQuery<ProjectDocumentEntity> = {
      projectId,
      deletedAt: null,
    };
    if (query.q) {
      const pattern = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [
        { title: pattern },
        { originalName: pattern },
        { description: pattern },
        { tags: pattern },
      ];
    }
    if (query.mimeType) filter.mimeType = query.mimeType;
    if (query.tag) filter.tags = query.tag;
    if (query.uploadedBy) filter.uploadedBy = query.uploadedBy;
    if (query.uploadedFrom || query.uploadedTo) {
      filter.createdAt = {
        ...(query.uploadedFrom ? { $gte: new Date(query.uploadedFrom) } : {}),
        ...(query.uploadedTo ? { $lte: new Date(query.uploadedTo) } : {}),
      };
    }
    return filter;
  }
}
