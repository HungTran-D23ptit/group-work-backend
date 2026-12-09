import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { ProjectRole } from './project-member.schema';

export type ProjectInvitationDocument = HydratedDocument<ProjectInvitationEntity>;
export type InvitationStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'REVOKED'
  | 'EXPIRED';

@Schema({
  collection: 'project_invitations',
  timestamps: true,
})
export class ProjectInvitationEntity {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ProjectEntity', required: true, index: true })
  projectId!: Types.ObjectId;

  @Prop({ required: true, lowercase: true, trim: true, index: true })
  email!: string;

  @Prop({ type: String, enum: ['MEMBER', 'VIEWER'], default: 'MEMBER' })
  role!: Exclude<ProjectRole, 'OWNER'>;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ProjectRoleEntity', default: null })
  projectRoleId!: Types.ObjectId | null;

  @Prop({ required: true, unique: true, index: true })
  token!: string;

  @Prop({ required: true })
  invitedBy!: string;

  @Prop({ type: String, default: null })
  inviterName!: string | null;

  @Prop({ type: String, default: null })
  inviterEmail!: string | null;

  @Prop({
    type: String,
    enum: ['PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED'],
    default: 'PENDING',
    index: true,
  })
  status!: InvitationStatus;

  @Prop({ type: Date, required: true, index: true })
  expiresAt!: Date;

  @Prop({ type: Date, default: null })
  acceptedAt!: Date | null;
}

export const ProjectInvitationSchema =
  SchemaFactory.createForClass(ProjectInvitationEntity);

