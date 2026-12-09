import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import {
  NOTIFICATION_TARGET_TYPES,
  NotificationTargetType,
} from '../../../common/interfaces/activity-event.interface';

@Schema({ _id: false })
export class NotificationTargetEntity {
  @Prop({ type: String, enum: NOTIFICATION_TARGET_TYPES, required: true })
  type!: NotificationTargetType;

  @Prop({ required: true })
  id!: string;

  @Prop({ type: String, default: null })
  taskId!: string | null;
}

export const NotificationTargetSchema = SchemaFactory.createForClass(
  NotificationTargetEntity,
);

export type NotificationDocument = HydratedDocument<NotificationEntity>;

@Schema({ collection: 'notifications', timestamps: true })
export class NotificationEntity {
  @Prop({ required: true, index: true })
  recipientId!: string;

  @Prop({ required: true, index: true })
  projectId!: string;

  @Prop({ required: true })
  type!: string;

  @Prop({ required: true, maxlength: 200 })
  title!: string;

  @Prop({ type: String, default: '', maxlength: 1000 })
  body!: string;

  @Prop({ type: String, default: null })
  actorId!: string | null;

  @Prop({ type: NotificationTargetSchema, required: true })
  target!: NotificationTargetEntity;

  @Prop({ required: true })
  sourceEventId!: string;

  @Prop({ type: Date, default: null })
  readAt!: Date | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const NotificationSchema =
  SchemaFactory.createForClass(NotificationEntity);
NotificationSchema.index(
  { sourceEventId: 1, recipientId: 1 },
  { unique: true },
);
NotificationSchema.index({ recipientId: 1, readAt: 1, createdAt: -1 });
NotificationSchema.index({ recipientId: 1, projectId: 1, createdAt: -1 });
