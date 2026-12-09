import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { User } from 'src/common/types/user.types';
import { Exclude } from 'class-transformer';

export class UserResponseDto implements User {
    @ApiProperty({
        description: 'Unique user identifier',
        format: 'uuid',
    })
    id: string;

    @ApiProperty({
        description: 'User email address',
        format: 'email',
    })
    email: string;

    @ApiProperty({
        description: 'User full name',
        required: false,
    })
    name?: string;

    @ApiProperty({
        description: 'User first name',
    })
    firstName: string;

    @ApiProperty({
        description: 'User last name',
    })
    lastName: string;

    @ApiProperty({
        description: 'User phone number',
        nullable: true,
    })
    phoneNumber: string | null;

    @ApiProperty({
        description: 'User profile picture URL',
        nullable: true,
    })
    avatar: string | null;

    @ApiProperty({
        description: 'Email verification status',
    })
    isVerified: boolean;

    @ApiProperty({
        description: 'Role IDs assigned to the user',
        required: false,
        type: [String],
    })
    role_ids?: string[];

    @ApiProperty({
        description: 'List of permission codes for the user',
        required: false,
        type: [String],
    })
    permissions?: string[];

    @ApiProperty({
        description: 'Account creation timestamp',
        format: 'date-time',
    })
    createdAt: Date;

    @ApiProperty({
        description: 'Last profile update timestamp',
        format: 'date-time',
    })
    updatedAt: Date;

    @ApiProperty({
        description: 'Account deletion timestamp',
        nullable: true,
        format: 'date-time',
    })
    deletedAt: Date | null;

    @Exclude()
    @ApiHideProperty()
    password: string;
}
