import {
  BadRequestException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import { EvidenceQueryDto } from '../dtos/evidence-query.dto';
import {
  EvidenceEntity,
  EvidenceType,
} from '../schemas/evidence.schema';
import { EvidenceStorageService } from './evidence-storage.service';
import {
  EvidenceRecordService,
  EvidenceResponse,
} from './evidence-record.service';

export interface EvidencePage {
  items: EvidenceResponse[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

@Injectable()
export class EvidenceQueryService {
  constructor(
    @InjectModel(EvidenceEntity.name)
    private readonly evidenceModel: Model<EvidenceEntity>,
    private readonly evidenceRecordService: EvidenceRecordService,
    private readonly storageService: EvidenceStorageService,
  ) {}

  async findMany(
    projectId: string,
    query: EvidenceQueryDto,
  ): Promise<EvidencePage> {
    if (
      query.createdFrom &&
      query.createdTo &&
      new Date(query.createdFrom) > new Date(query.createdTo)
    ) {
      throw new BadRequestException(
        'createdFrom must be earlier than or equal to createdTo',
      );
    }

    const filter: FilterQuery<EvidenceEntity> = { projectId };
    if (query.status) filter.status = query.status;
    if (query.type) filter.type = query.type;
    if (query.taskId) filter.taskId = query.taskId;
    if (query.requirementId) {
      filter.requirementIds = query.requirementId;
    }
    if (query.createdBy) filter.createdBy = query.createdBy;
    if (query.createdFrom || query.createdTo) {
      filter.createdAt = {};
      if (query.createdFrom) {
        filter.createdAt.$gte = new Date(query.createdFrom);
      }
      if (query.createdTo) {
        filter.createdAt.$lte = new Date(query.createdTo);
      }
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;
    const [documents, total] = await Promise.all([
      this.evidenceModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      this.evidenceModel.countDocuments(filter).exec(),
    ]);

    return {
      items: documents.map((document) =>
        this.evidenceRecordService.toResponse(document),
      ),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(
    projectId: string,
    evidenceId: string,
  ): Promise<EvidenceResponse> {
    return this.evidenceRecordService.toResponse(
      await this.evidenceRecordService.getEvidence(projectId, evidenceId),
    );
  }

  async openFile(
    projectId: string,
    evidenceId: string,
  ): Promise<StreamableFile> {
    const evidence = await this.evidenceRecordService.getEvidence(
      projectId,
      evidenceId,
    );
    if (
      evidence.type !== EvidenceType.FILE ||
      !evidence.storageKey ||
      !evidence.originalName ||
      !evidence.mimeType
    ) {
      throw new NotFoundException('Evidence does not contain a file');
    }

    const file = await this.storageService.open({
      storageKey: evidence.storageKey,
      documentId: evidence.documentId ?? null,
    });
    const safeName = encodeURIComponent(
      evidence.originalName.replace(/[\r\n"]/g, ''),
    );
    return new StreamableFile(file.stream, {
      type: evidence.mimeType,
      length: file.sizeBytes,
      disposition: `attachment; filename*=UTF-8''${safeName}`,
    });
  }
}
