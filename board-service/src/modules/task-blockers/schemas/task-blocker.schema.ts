import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum BlockerStatus {
  OPEN = 'OPEN',
  RESOLVED = 'RESOLVED',
}

export type TaskBlockerDocument = HydratedDocument<TaskBlockerEntity>;

@Schema({ collection: 'task_blockers', timestamps: true })
export class TaskBlockerEntity {
  @Prop({ required: true, index: true, immutable: true })
  projectId!: string;

  @Prop({ required: true, index: true, immutable: true })
  taskId!: string;

  @Prop({ required: true, maxlength: 200 })
  title!: string;

  @Prop({ type: String, default: null, maxlength: 2000 })
  description!: string | null;

  @Prop({ enum: BlockerStatus, default: BlockerStatus.OPEN, index: true })
  status!: BlockerStatus;

  @Prop({ required: true, immutable: true })
  createdBy!: string;

  @Prop({ type: String, default: null })
  resolvedBy!: string | null;

  @Prop({ type: Date, default: null })
  resolvedAt!: Date | null;

  @Prop({ type: String, default: null, maxlength: 2000 })
  resolution!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const TaskBlockerSchema = SchemaFactory.createForClass(TaskBlockerEntity);
TaskBlockerSchema.index({ projectId: 1, status: 1, createdAt: -1 });
