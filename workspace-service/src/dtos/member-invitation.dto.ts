import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class InviteMemberDto {
  @ApiProperty({ example: 'member@ptit.edu.vn' })
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @IsNotEmpty()
  email!: string;

  @ApiPropertyOptional({ enum: ['MEMBER', 'VIEWER'], default: 'MEMBER' })
  @IsOptional()
  @IsIn(['MEMBER', 'VIEWER'])
  role?: 'MEMBER' | 'VIEWER';

  @ApiPropertyOptional({ example: '6748e1a2b3c4d5e6f7a8b9c2' })
  @IsOptional()
  @IsString()
  projectRoleId?: string;

  @ApiPropertyOptional({ example: 72, default: 72 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  expiresInHours?: number;
}

export class AcceptInvitationDto {
  @ApiProperty({ example: 'inv-token-uuid' })
  @IsString()
  @IsNotEmpty({ message: 'Mã lời mời không được để trống' })
  token!: string;
}

export class UpdateMemberRoleDto {
  @ApiPropertyOptional({ enum: ['MEMBER', 'VIEWER'], example: 'MEMBER' })
  @IsOptional()
  @IsIn(['MEMBER', 'VIEWER'])
  role?: 'MEMBER' | 'VIEWER';

  @ApiPropertyOptional({ example: '6748e1a2b3c4d5e6f7a8b9c2' })
  @IsOptional()
  @IsString()
  projectRoleId?: string;
}

export class TransferOwnershipDto {
  @ApiProperty({ example: '6748e1a2b3c4d5e6f7a8b9c0' })
  @IsString()
  @IsNotEmpty({ message: 'newOwnerUserId không được để trống' })
  newOwnerUserId!: string;
}

