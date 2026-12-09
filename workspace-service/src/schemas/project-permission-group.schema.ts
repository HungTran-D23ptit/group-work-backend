import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ProjectPermissionGroupDocument =
  HydratedDocument<ProjectPermissionGroupEntity>;

@Schema({ collection: 'project_permission_groups', timestamps: true })
export class ProjectPermissionGroupEntity {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  code!: string;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ default: 0 })
  position!: number;
}

export const ProjectPermissionGroupSchema = SchemaFactory.createForClass(
  ProjectPermissionGroupEntity,
);

