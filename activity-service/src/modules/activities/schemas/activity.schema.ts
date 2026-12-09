import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, MongooseQueryMiddleware, Schema as MongooseSchema } from 'mongoose';
import {
  ACTIVITY_ENTITY_TYPES,
  ACTIVITY_SOURCES,
  ActivityEntityType,
  ActivityMetadata,
  ActivitySource,
} from '../../../common/interfaces/activity-event.interface';

export class ActivityImmutableError extends Error {
  constructor() {
    super('Activity log entries are append-only');
    this.name = 'ActivityImmutableError';
  }
}

export type ActivityDocument = HydratedDocument<ActivityEntity>;

@Schema({
  collection: 'activities',
  timestamps: { createdAt: 'recordedAt', updatedAt: false },
})
export class ActivityEntity {
  @Prop({ required: true, unique: true, immutable: true })
  eventId!: string;

  @Prop({ type: String, enum: ACTIVITY_SOURCES, required: true, immutable: true })
  source!: ActivitySource;

  @Prop({ required: true, immutable: true })
  projectId!: string;

  @Prop({ required: true, immutable: true })
  actorId!: string;

  @Prop({ type: String, default: null, immutable: true })
  actorName!: string | null;

  @Prop({ required: true, immutable: true })
  action!: string;

  @Prop({
    type: String,
    enum: ACTIVITY_ENTITY_TYPES,
    required: true,
    immutable: true,
  })
  entityType!: ActivityEntityType;

  @Prop({ required: true, immutable: true })
  entityId!: string;

  @Prop({ required: true, maxlength: 500, immutable: true })
  summary!: string;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {}, immutable: true })
  metadata!: ActivityMetadata;

  @Prop({ type: Date, required: true, immutable: true })
  occurredAt!: Date;

  recordedAt!: Date;
}

export const ActivitySchema = SchemaFactory.createForClass(ActivityEntity);
ActivitySchema.index({ projectId: 1, occurredAt: -1, _id: -1 });
ActivitySchema.index({ projectId: 1, entityType: 1, entityId: 1, occurredAt: -1 });
ActivitySchema.index({ projectId: 1, actorId: 1, occurredAt: -1 });

const BLOCKED_QUERY_OPERATIONS: MongooseQueryMiddleware[] = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'findOneAndReplace',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
];

ActivitySchema.pre(BLOCKED_QUERY_OPERATIONS, function rejectMutation(next) {
  next(new ActivityImmutableError());
});

ActivitySchema.pre('save', function rejectResave(next) {
  next(this.isNew ? undefined : new ActivityImmutableError());
});
