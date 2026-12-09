import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { ProjectRole } from './project-member.schema';

export type ProjectRoleDocument = HydratedDocument<ProjectRoleEntity>;

@Schema({ collection: 'project_roles', timestamps: true })
export class ProjectRoleEntity {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ProjectEntity', required: true, index: true })
  projectId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, lowercase: true, trim: true })
  code!: string;

  @Prop({ default: '' })
  description!: string;

  @Prop({
    type: String,
    enum: ['OWNER', 'MEMBER', 'VIEWER'],
    default: 'MEMBER',
  })
  baseRole!: ProjectRole;

  @Prop({ type: [String], default: [] })
  permissions!: string[];

  @Prop({ default: false })
  isSystem!: boolean;

  @Prop({ default: false })
  isProtected!: boolean;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const ProjectRoleSchema =
  SchemaFactory.createForClass(ProjectRoleEntity);

ProjectRoleSchema.index({ projectId: 1, code: 1 }, { unique: true });

