import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { EvidencePolicyMode } from '../../../common/clients/workspace.client';

export enum TaskResultStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  CHANGES_REQUESTED = 'CHANGES_REQUESTED',
}

export enum TaskResultDecision {
  APPROVED = 'APPROVED',
  CHANGES_REQUESTED = 'CHANGES_REQUESTED',
}

@Schema({ _id: false })
export class TaskResultEvidenceSnapshot {
  @Prop({ required: true })
  evidenceId!: string;

  @Prop({ required: true })
  title!: string;

  @Prop({ required: true })
  type!: string;

  @Prop({ required: true })
  status!: string;

  @Prop({ required: true })
  version!: number;

  @Prop({ type: String, default: null })
  documentId!: string | null;
}

export const TaskResultEvidenceSnapshotSchema = SchemaFactory.createForClass(
  TaskResultEvidenceSnapshot,
);

@Schema({ _id: false })
export class TaskResultReview {
  @Prop({ enum: TaskResultDecision, required: true })
  decision!: TaskResultDecision;

  @Prop({ type: String, default: null })
  reason!: string | null;

  @Prop({ required: true })
  reviewedBy!: string;

  @Prop({ type: Date, required: true })
  reviewedAt!: Date;
}

export const TaskResultReviewSchema =
  SchemaFactory.createForClass(TaskResultReview);

export type TaskResultDocument = HydratedDocument<TaskResultEntity>;

@Schema({ collection: 'task_results', timestamps: true })
export class TaskResultEntity {
  @Prop({ required: true, index: true, immutable: true })
  projectId!: string;

  @Prop({ required: true, index: true, immutable: true })
  taskId!: string;

  @Prop({ required: true, immutable: true })
  attempt!: number;

  @Prop({ required: true, maxlength: 4000, immutable: true })
  summary!: string;

  @Prop({ type: [String], default: [], immutable: true })
  links!: string[];

  @Prop({
    type: [TaskResultEvidenceSnapshotSchema],
    default: [],
    immutable: true,
  })
  evidence!: TaskResultEvidenceSnapshot[];

  @Prop({ type: String, required: true, immutable: true })
  evidencePolicy!: EvidencePolicyMode;

  @Prop({ required: true, index: true, immutable: true })
  submittedBy!: string;

  @Prop({ type: String, default: null, immutable: true })
  assigneeIdAtSubmission!: string | null;

  @Prop({ type: Date, default: null, immutable: true })
  dueDateAtSubmission!: Date | null;

  @Prop({
    enum: TaskResultStatus,
    default: TaskResultStatus.PENDING,
    index: true,
  })
  status!: TaskResultStatus;

  @Prop({ type: TaskResultReviewSchema, default: null })
  review!: TaskResultReview | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const TaskResultSchema = SchemaFactory.createForClass(TaskResultEntity);
TaskResultSchema.index({ taskId: 1, attempt: 1 }, { unique: true });
TaskResultSchema.index(
  { taskId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: TaskResultStatus.PENDING },
    name: 'one_pending_result_per_task',
  },
);
