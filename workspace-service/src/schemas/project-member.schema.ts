import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type ProjectMemberDocument = HydratedDocument<ProjectMemberEntity>;
export type ProjectRole = 'OWNER' | 'MEMBER' | 'VIEWER';

@Schema({
  collection: 'project_members',
  timestamps: true,
})
export class ProjectMemberEntity {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ProjectEntity', required: true, index: true })
  projectId!: Types.ObjectId;

  @Prop({ required: true, index: true })
  userId!: string;

  @Prop({ default: '', lowercase: true, trim: true })
  email!: string;

  @Prop({ default: '', trim: true })
  displayName!: string;

  @Prop({ type: String, enum: ['OWNER', 'MEMBER', 'VIEWER'], default: 'MEMBER' })
  role!: ProjectRole;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ProjectRoleEntity', default: null })
  projectRoleId!: Types.ObjectId | null;

  @Prop({ type: Date, default: () => new Date() })
  joinedAt!: Date;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const ProjectMemberSchema =
  SchemaFactory.createForClass(ProjectMemberEntity);
ProjectMemberSchema.index({ projectId: 1, userId: 1 });

