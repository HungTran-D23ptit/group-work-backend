import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum EvidenceStatus {
  SUBMITTED = 'SUBMITTED',
  NEEDS_SUPPLEMENT = 'NEEDS_SUPPLEMENT',
  APPROVED = 'APPROVED',
  WITHDRAWN = 'WITHDRAWN',
  REPLACED = 'REPLACED',
}

export enum EvidenceType {
  FILE = 'FILE',
  LINK = 'LINK',
}

@Schema({ _id: false })
export class EvidenceRevision {
  @Prop({ required: true })
  version!: number;

  @Prop({ required: true })
  title!: string;

  @Prop({ type: String, default: '' })
  description!: string;

  @Prop({ enum: EvidenceType, required: true })
  type!: EvidenceType;

  @Prop({ type: String, default: null })
  url!: string | null;

  @Prop({ type: String, default: null })
  storageKey!: string | null;

  @Prop({ type: String, default: null })
  originalName!: string | null;

  @Prop({ type: String, default: null })
  mimeType!: string | null;

  @Prop({ type: Number, default: null })
  sizeBytes!: number | null;

  @Prop({ required: true })
  changedBy!: string;

  @Prop({ required: true })
  changedAt!: Date;
}

export const EvidenceRevisionSchema =
  SchemaFactory.createForClass(EvidenceRevision);

export type EvidenceDocument = HydratedDocument<EvidenceEntity>;

@Schema({
  collection: 'evidences',
  timestamps: true,
})
export class EvidenceEntity {
  @Prop({ required: true, index: true })
  projectId!: string;

  @Prop({ type: String, default: null, index: true })
  taskId!: string | null;

  @Prop({ type: [String], default: [] })
  requirementIds!: string[];

  @Prop({ required: true, trim: true, maxlength: 160 })
  title!: string;

  @Prop({ type: String, default: '', maxlength: 4000 })
  description!: string;

  @Prop({ enum: EvidenceType, required: true })
  type!: EvidenceType;

  @Prop({ type: String, default: null })
  url!: string | null;

  @Prop({ type: String, default: null })
  storageKey!: string | null;

  @Prop({ type: String, default: null })
  originalName!: string | null;

  @Prop({ type: String, default: null })
  mimeType!: string | null;

  @Prop({ type: Number, default: null })
  sizeBytes!: number | null;

  @Prop({ type: String, default: null, index: true })
  documentId!: string | null;

  @Prop({ type: Number, default: null })
  documentVersion!: number | null;

  @Prop({ required: true, index: true })
  createdBy!: string;

  @Prop({ enum: EvidenceStatus, default: EvidenceStatus.SUBMITTED, index: true })
  status!: EvidenceStatus;

  @Prop({ type: String, default: null })
  reviewComment!: string | null;

  @Prop({ type: String, default: null })
  reviewedBy!: string | null;

  @Prop({ type: Date, default: null })
  reviewedAt!: Date | null;

  @Prop({ type: String, default: null })
  replacementOf!: string | null;

  @Prop({ type: String, default: null })
  replacedBy!: string | null;

  @Prop({ default: 1 })
  version!: number;

  @Prop({ type: [EvidenceRevisionSchema], default: [] })
  history!: EvidenceRevision[];

  createdAt!: Date;
  updatedAt!: Date;
}

export const EvidenceSchema = SchemaFactory.createForClass(EvidenceEntity);
EvidenceSchema.index({ projectId: 1, createdAt: -1 });
EvidenceSchema.index({ projectId: 1, status: 1, createdAt: -1 });
