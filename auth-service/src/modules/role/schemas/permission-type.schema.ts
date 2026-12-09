import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type PermissionTypeDocument = HydratedDocument<PermissionTypeEntity>;

@Schema({
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'permission_types',
})
export class PermissionTypeEntity {
    @Prop({ required: true, unique: true, trim: true })
    code!: string;

    @Prop({ required: true, trim: true })
    name!: string;

    @Prop({ required: true, default: 0 })
    position!: number;

    created_at!: Date;
    updated_at!: Date;
}

export const PermissionTypeSchema = SchemaFactory.createForClass(PermissionTypeEntity);

