import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type RequirementEvidenceLinkDocument =
  HydratedDocument<RequirementEvidenceLinkEntity>;

@Schema({
  collection: 'requirement_evidence_links',
  timestamps: true,
})
export class RequirementEvidenceLinkEntity {
  @Prop({ required: true, index: true })
  projectId!: string;

  @Prop({ required: true, index: true })
  requirementId!: string;

  @Prop({ required: true, index: true })
  taskId!: string;

  @Prop({ required: true, index: true })
  evidenceId!: string;

  @Prop({ required: true })
  createdBy!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export const RequirementEvidenceLinkSchema =
  SchemaFactory.createForClass(RequirementEvidenceLinkEntity);
RequirementEvidenceLinkSchema.index(
  { projectId: 1, requirementId: 1, taskId: 1, evidenceId: 1 },
  { unique: true },
);
