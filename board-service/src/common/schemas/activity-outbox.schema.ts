import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { ActivityEventPayload } from '../interfaces/activity-event.interface';

export enum ActivityOutboxStatus {
  PENDING = 'PENDING',
  FAILED = 'FAILED',
}

export type ActivityOutboxDocument = HydratedDocument<ActivityOutboxEntity>;

@Schema({ collection: 'activity_outbox', timestamps: true })
export class ActivityOutboxEntity {
  @Prop({ required: true, unique: true })
  eventId!: string;

  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  payload!: ActivityEventPayload;

  @Prop({
    enum: ActivityOutboxStatus,
    default: ActivityOutboxStatus.PENDING,
    index: true,
  })
  status!: ActivityOutboxStatus;

  @Prop({ default: 0 })
  attempts!: number;

  @Prop({ type: Date, required: true, index: true })
  nextAttemptAt!: Date;

  @Prop({ type: String, default: null })
  lastError!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ActivityOutboxSchema =
  SchemaFactory.createForClass(ActivityOutboxEntity);
