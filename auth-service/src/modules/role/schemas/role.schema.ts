import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type RoleDocument = HydratedDocument<RoleEntity>;

@Schema({
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'roles',
})
export class RoleEntity {
    @Prop({ required: true, trim: true })
    name!: string;

    @Prop({ type: String, default: null, trim: true, index: true })
    code!: string | null;

    @Prop({ default: '', trim: true })
    description!: string;

    @Prop({ default: true })
    can_edit!: boolean;

    @Prop({ default: true })
    can_delete!: boolean;

    @Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'PermissionEntity' }], default: [] })
    permission_ids!: Types.ObjectId[];

    created_at!: Date;
    updated_at!: Date;
}

export const RoleSchema = SchemaFactory.createForClass(RoleEntity);

