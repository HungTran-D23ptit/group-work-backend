import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ProjectPermissionDocument =
  HydratedDocument<ProjectPermissionEntity>;

@Schema({ collection: 'project_permissions', timestamps: true })
export class ProjectPermissionEntity {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  code!: string;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ default: '', trim: true })
  description!: string;

  @Prop({ required: true, lowercase: true, trim: true, index: true })
  groupCode!: string;

  @Prop({ default: 0 })
  position!: number;
}

export const ProjectPermissionSchema = SchemaFactory.createForClass(
  ProjectPermissionEntity,
);

