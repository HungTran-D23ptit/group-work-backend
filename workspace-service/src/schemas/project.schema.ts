import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type ProjectDocument = HydratedDocument<ProjectEntity>;
export type ProjectStatus = 'ACTIVE' | 'CLOSED';
export type BoardInitStatus = 'READY' | 'PENDING';
export type EvidencePolicyMode =
  | 'OPTIONAL'
  | 'BEFORE_APPROVAL'
  | 'SUPPLEMENT_AFTER_APPROVAL';

export interface EvidencePolicyConfig {
  mode: EvidencePolicyMode;
  supplementDeadlineHours?: number;
}

export interface ApprovalPolicyConfig {
  requireOwnerApproval: boolean;
  allowSelfApproval: boolean;
}

export interface ProjectSettingsConfig {
  enableCycles: boolean;
  enableModules: boolean;
  enableViews: boolean;
  enablePages: boolean;
  enableAnalytics: boolean;
}

@Schema({
  collection: 'projects',
  timestamps: true,
})
export class ProjectEntity {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'WorkspaceEntity', required: true, index: true })
  workspaceId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, uppercase: true, trim: true })
  identifier!: string;

  @Prop({ default: '', trim: true })
  description!: string;

  @Prop({ type: String, enum: ['ACTIVE', 'CLOSED'], default: 'ACTIVE', index: true })
  status!: ProjectStatus;

  @Prop({ type: String, enum: ['READY', 'PENDING'], default: 'PENDING' })
  boardInitStatus!: BoardInitStatus;

  @Prop({ required: true, index: true })
  ownerId!: string;

  @Prop({
    type: Object,
    default: () => ({
      enableCycles: true,
      enableModules: true,
      enableViews: true,
      enablePages: true,
      enableAnalytics: true,
    }),
  })
  settings!: ProjectSettingsConfig;

  @Prop({
    type: Object,
    default: () => ({
      mode: 'OPTIONAL',
    }),
  })
  evidencePolicy!: EvidencePolicyConfig;

  @Prop({
    type: Object,
    default: () => ({
      requireOwnerApproval: true,
      allowSelfApproval: false,
    }),
  })
  approvalPolicy!: ApprovalPolicyConfig;

  @Prop({ type: Date, default: null })
  closedAt!: Date | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const ProjectSchema = SchemaFactory.createForClass(ProjectEntity);
ProjectSchema.index({ workspaceId: 1, identifier: 1 }, { unique: true });

