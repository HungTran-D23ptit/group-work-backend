import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type PermissionDocument = HydratedDocument<PermissionEntity>;

@Schema({
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'permissions',
})
export class PermissionEntity {
    @Prop({ required: true, unique: true, trim: true })
    code!: string;

    @Prop({ required: true, trim: true })
    description!: string;

    @Prop({ type: String, default: null, trim: true, index: true })
    permission_group_code!: string | null;

    @Prop({ type: String, default: null, trim: true })
    permission_type_code!: string | null;

    created_at!: Date;
    updated_at!: Date;
}

export const PermissionSchema = SchemaFactory.createForClass(PermissionEntity);

