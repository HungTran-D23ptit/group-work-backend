import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UserPreferenceDocument = HydratedDocument<UserPreferenceEntity>;

@Schema({
  collection: 'user_preferences',
  timestamps: true,
})
export class UserPreferenceEntity {
  @Prop({ required: true, unique: true, index: true })
  userId!: string;

  @Prop({ type: String, enum: ['light', 'dark', 'system'], default: 'light' })
  theme!: 'light' | 'dark' | 'system';

  @Prop({ type: String, enum: ['vi', 'en'], default: 'vi' })
  language!: 'vi' | 'en';

  @Prop({ type: String, enum: ['kanban', 'list', 'calendar'], default: 'kanban' })
  defaultView!: 'kanban' | 'list' | 'calendar';

  @Prop({ default: true })
  emailNotifications!: boolean;

  @Prop({ default: true })
  inAppNotifications!: boolean;

  @Prop({ type: Object, default: {} })
  custom!: Record<string, unknown>;
}

export const UserPreferenceSchema =
  SchemaFactory.createForClass(UserPreferenceEntity);

