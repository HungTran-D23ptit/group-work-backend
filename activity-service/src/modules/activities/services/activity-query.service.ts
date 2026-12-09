import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, isValidObjectId, Model } from 'mongoose';
import { Paginated } from '../../../common/interfaces/api-response.interface';
import {
  assertDateRange,
  resolvePage,
  toPage,
} from '../../../common/utils/pagination';
import { ActivityQueryDto } from '../dtos/activity-query.dto';
import { ActivityEntity } from '../schemas/activity.schema';
import { ActivityResponse, toActivityResponse } from './activity-response';

type ActivityFilterField = keyof Pick<
  ActivityQueryDto,
  'action' | 'source' | 'entityType' | 'entityId' | 'actorId'
>;

const EXACT_FILTER_FIELDS: readonly ActivityFilterField[] = [
  'action',
  'source',
  'entityType',
  'entityId',
  'actorId',
];

@Injectable()
export class ActivityQueryService {
  constructor(
    @InjectModel(ActivityEntity.name)
    private readonly activityModel: Model<ActivityEntity>,
  ) {}

  async findMany(
    projectId: string,
    query: ActivityQueryDto,
  ): Promise<Paginated<ActivityResponse>> {
    const filter = this.buildFilter(projectId, query);
    const page = resolvePage(query);
    const [documents, total] = await Promise.all([
      this.activityModel
        .find(filter)
        .sort({ occurredAt: -1, _id: -1 })
        .skip(page.skip)
        .limit(page.limit),
      this.activityModel.countDocuments(filter),
    ]);
    return toPage(documents, total, page, toActivityResponse);
  }

  async findOne(projectId: string, activityId: string): Promise<ActivityResponse> {
    const activity = isValidObjectId(activityId)
      ? await this.activityModel.findOne({ _id: activityId, projectId })
      : null;
    if (!activity) {
      throw new NotFoundException('Activity not found');
    }
    return toActivityResponse(activity);
  }

  buildFilter(
    projectId: string,
    query: ActivityQueryDto,
  ): FilterQuery<ActivityEntity> {
    if (!assertDateRange(query.from, query.to)) {
      throw new BadRequestException('from must be earlier than or equal to to');
    }
    const filter: FilterQuery<ActivityEntity> = { projectId };
    for (const field of EXACT_FILTER_FIELDS) {
      const value = query[field];
      if (value) {
        filter[field] = value;
      }
    }
    if (query.from || query.to) {
      filter.occurredAt = {
        ...(query.from ? { $gte: new Date(query.from) } : {}),
        ...(query.to ? { $lte: new Date(query.to) } : {}),
      };
    }
    return filter;
  }
}
