import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

@Schema({ _id: false })
export class DocumentRevision {
  @Prop({ required: true })
  version!: number;

  @Prop({ required: true })
  title!: string;

  @Prop({ required: true })
  originalName!: string;

  @Prop({ required: true })
  mimeType!: string;

  @Prop({ required: true })
  sizeBytes!: number;

  @Prop({ required: true })
  storageKey!: string;

  @Prop({ required: true })
  changedBy!: string;

  @Prop({ type: Date, required: true })
  changedAt!: Date;
}

export const DocumentRevisionSchema =
  SchemaFactory.createForClass(DocumentRevision);

export type ProjectDocumentDocument = HydratedDocument<ProjectDocumentEntity>;

@Schema({ collection: 'documents', timestamps: true })
export class ProjectDocumentEntity {
  @Prop({ required: true, index: true })
  projectId!: string;

  @Prop({ required: true, trim: true, maxlength: 160 })
  title!: string;

  @Prop({ type: String, default: '', maxlength: 4000 })
  description!: string;

  @Prop({ type: [String], default: [] })
  tags!: string[];

  @Prop({ required: true })
  originalName!: string;

  @Prop({ required: true })
  mimeType!: string;

  @Prop({ required: true })
  sizeBytes!: number;

  @Prop({ required: true })
  storageKey!: string;

  @Prop({ required: true, index: true })
  uploadedBy!: string;

  @Prop({ default: 1 })
  version!: number;

  @Prop({ type: [DocumentRevisionSchema], default: [] })
  history!: DocumentRevision[];

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  deletedBy!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ProjectDocumentSchema = SchemaFactory.createForClass(
  ProjectDocumentEntity,
);
ProjectDocumentSchema.index({ projectId: 1, deletedAt: 1, createdAt: -1 });
ProjectDocumentSchema.index({ projectId: 1, tags: 1 });
