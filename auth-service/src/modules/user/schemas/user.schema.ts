import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type UserDocument = HydratedDocument<UserEntity>;

@Schema({
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    collection: 'users',
})
export class UserEntity {
    @Prop({ required: true, unique: true, lowercase: true, trim: true })
    email!: string;

    @Prop({ default: '' })
    firstName!: string;

    @Prop({ default: '' })
    lastName!: string;

    @Prop({ type: String, default: null })
    phoneNumber!: string | null;

    @Prop({ type: String, default: null })
    avatar!: string | null;

    @Prop({ default: true })
    isVerified!: boolean;

    @Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'RoleEntity' }], default: [] })
    role_ids!: Types.ObjectId[];

    @Prop({ required: true })
    password!: string;

    @Prop({ type: Date, default: null })
    deletedAt!: Date | null;

    createdAt!: Date;
    updatedAt!: Date;
}

export const UserSchema = SchemaFactory.createForClass(UserEntity);

