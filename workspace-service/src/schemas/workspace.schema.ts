import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type WorkspaceDocument = HydratedDocument<WorkspaceEntity>;

@Schema({
  collection: 'workspaces',
  timestamps: true,
})
export class WorkspaceEntity {
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  slug!: string;

  @Prop({ default: '', trim: true })
  description!: string;

  @Prop({ type: String, default: null })
  logoUrl!: string | null;

  @Prop({ required: true, index: true })
  ownerId!: string;

  @Prop({ type: [String], default: [] })
  memberIds!: string[];

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const WorkspaceSchema = SchemaFactory.createForClass(WorkspaceEntity);

