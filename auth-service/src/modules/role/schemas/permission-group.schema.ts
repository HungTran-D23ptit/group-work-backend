import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type PermissionGroupDocument = HydratedDocument<PermissionGroupEntity>;

@Schema({
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'permission_groups',
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
})
export class PermissionGroupEntity {
    @Prop({ required: true, unique: true, trim: true })
    code!: string;

    @Prop({ required: true, trim: true })
    name!: string;

    @Prop({ required: true, default: 0 })
    position!: number;

    created_at!: Date;
    updated_at!: Date;
}

export const PermissionGroupSchema = SchemaFactory.createForClass(PermissionGroupEntity);

PermissionGroupSchema.virtual('permissions', {
    ref: 'PermissionEntity',
    localField: 'code',
    foreignField: 'permission_group_code',
});

