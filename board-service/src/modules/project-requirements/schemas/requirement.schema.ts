import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export const REQUIREMENT_PRIORITIES = ['URGENT', 'HIGH', 'MEDIUM', 'LOW', 'NONE'] as const;
export type RequirementPriority = (typeof REQUIREMENT_PRIORITIES)[number];

export type RequirementDocument = HydratedDocument<RequirementEntity>;

@Schema({ collection: 'requirements', timestamps: true })
export class RequirementEntity {
  @Prop({ required: true, index: true, immutable: true })
  projectId!: string;

  @Prop({ required: true, immutable: true })
  code!: string;

  @Prop({ required: true, maxlength: 200 })
  title!: string;

  @Prop({ type: String, default: null, maxlength: 5000 })
  description!: string | null;

  @Prop({ type: String, enum: REQUIREMENT_PRIORITIES, default: 'NONE' })
  priority!: RequirementPriority;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  acceptance!: { status?: string; comment?: string; acceptedBy?: string; acceptedAt?: Date } | null;

  @Prop({ required: true, immutable: true })
  createdBy!: string;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;

  @Prop({ type: Date, default: null, index: true })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  deletedBy!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const RequirementSchema = SchemaFactory.createForClass(RequirementEntity);
RequirementSchema.index({ projectId: 1, code: 1 }, { unique: true });
RequirementSchema.index({ projectId: 1, deletedAt: 1, createdAt: -1 });
