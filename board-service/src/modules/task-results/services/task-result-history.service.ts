import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import { Paginated } from '../../../common/interfaces/api-response.interface';
import { resolvePage, toPage } from '../../../common/utils/pagination';
import { TaskResultQueryDto } from '../dtos/task-result-query.dto';
import { TaskResultEntity } from '../schemas/task-result.schema';
import { TaskReferenceService } from './task-reference.service';
import {
  TaskResultRecordService,
  TaskResultResponse,
} from './task-result-record.service';

@Injectable()
export class TaskResultHistoryService {
  constructor(
    @InjectModel(TaskResultEntity.name)
    private readonly resultModel: Model<TaskResultEntity>,
    private readonly recordService: TaskResultRecordService,
    private readonly taskReferenceService: TaskReferenceService,
  ) {}

  async findMany(
    projectId: string,
    taskId: string,
    query: TaskResultQueryDto,
  ): Promise<Paginated<TaskResultResponse>> {
    const task = await this.taskReferenceService.getTask(projectId, taskId);
    const filter: FilterQuery<TaskResultEntity> = { projectId: task.projectId, taskId: task.id };
    if (query.status) filter.status = query.status;

    const page = resolvePage(query);
    const [documents, total] = await Promise.all([
      this.resultModel
        .find(filter)
        .sort({ attempt: -1 })
        .skip(page.skip)
        .limit(page.limit)
        .exec(),
      this.resultModel.countDocuments(filter).exec(),
    ]);
    return toPage(documents, total, page, (document) =>
      this.recordService.toResponse(document),
    );
  }

  async findOne(
    projectId: string,
    taskId: string,
    resultId: string,
  ): Promise<TaskResultResponse> {
    const task = await this.taskReferenceService.getTask(projectId, taskId);
    return this.recordService.toResponse(
      await this.recordService.getResult(task.projectId, task.id, resultId),
    );
  }
}
