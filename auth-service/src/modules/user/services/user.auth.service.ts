import {
    BadRequestException,
    Injectable,
    NotFoundException,
    Optional,
    StreamableFile,
} from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from 'src/common/services/database.service';
import { RoleService } from 'src/modules/role/services/role.service';
import { UserResponseDto } from '../dtos/user.response.dto';

export interface UploadedAvatarFile {
    buffer: Buffer;
    mimetype: string;
    originalname: string;
    size: number;
}

const ALLOWED_AVATAR_MIME_TO_EXT: Readonly<Record<string, string>> = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
};

const EXT_TO_MIME: Readonly<Record<string, string>> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
};

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

@Injectable()
export class UserAuthService {
    constructor(
        private readonly databaseService: DatabaseService,
        @Optional() private readonly roleService?: RoleService,
    ) {}

    private async attachPermissions(user: UserResponseDto | null): Promise<UserResponseDto | null> {
        if (!user) return null;
        let permissions: string[] = [];
        if (this.roleService) {
            if (user.role_ids && user.role_ids.length > 0) {
                permissions = await this.roleService.getPermissionsByRoleIds(user.role_ids);
            } else {
                permissions = await this.roleService.getPermissionsByRoleCode('user');
            }
        }
        return {
            ...user,
            permissions,
        };
    }

    async getUserProfile(userId: string): Promise<UserResponseDto | null> {
        const user = await this.databaseService.userRepository.findById(userId);
        return this.attachPermissions(user);
    }

    async getUserProfileByEmail(email: string): Promise<UserResponseDto | null> {
        return this.databaseService.userRepository.findByEmail(email);
    }

    async updateUserProfile(userId: string, updateDto: any): Promise<UserResponseDto> {
        let firstName = updateDto.firstName?.trim();
        let lastName = updateDto.lastName?.trim();
        if (updateDto.name && !firstName && !lastName) {
            const parts = updateDto.name.trim().split(/\s+/);
            firstName = parts[0] || '';
            lastName = parts.slice(1).join(' ');
        }
        const updated = (await this.databaseService.userRepository.update(userId, {
            firstName,
            lastName,
            email: updateDto.email,
            phoneNumber: updateDto.phoneNumber,
            avatar: updateDto.avatar,
        })) as UserResponseDto;
        return (await this.attachPermissions(updated)) as UserResponseDto;
    }

    async updatePassword(userId: string, hashedPassword: string): Promise<UserResponseDto> {
        return this.databaseService.userRepository.update(userId, {
            password: hashedPassword,
        }) as Promise<UserResponseDto>;
    }

    async uploadAvatar(
        userId: string,
        file: UploadedAvatarFile | undefined,
    ): Promise<UserResponseDto> {
        if (!file || !file.buffer || file.size <= 0) {
            throw new BadRequestException('Vui lòng chọn tệp ảnh đại diện để tải lên');
        }
        if (file.size > MAX_AVATAR_BYTES) {
            throw new BadRequestException('Kích thước ảnh đại diện tối đa là 5MB');
        }
        const ext = ALLOWED_AVATAR_MIME_TO_EXT[file.mimetype?.toLowerCase()];
        if (!ext) {
            throw new BadRequestException(
                'Định dạng ảnh không hợp lệ (chỉ hỗ trợ JPG, PNG, WEBP, GIF)',
            );
        }

        const storageDir =
            process.env.AVATAR_STORAGE_DIR ||
            path.resolve(process.cwd(), 'uploads/avatars');
        await mkdir(storageDir, { recursive: true });

        const fileName = `${userId}-${randomUUID()}${ext}`;
        const filePath = path.join(storageDir, fileName);
        await writeFile(filePath, file.buffer);

        const avatarUrl = `/api/user/avatar/${fileName}`;
        const updated = (await this.databaseService.userRepository.update(userId, {
            avatar: avatarUrl,
        })) as UserResponseDto;
        return (await this.attachPermissions(updated)) as UserResponseDto;
    }

    async getAvatarFile(fileName: string): Promise<StreamableFile> {
        const safeName = path.basename(fileName);
        if (!safeName || safeName !== fileName || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
            throw new BadRequestException('Tên tệp ảnh đại diện không hợp lệ');
        }
        const storageDir =
            process.env.AVATAR_STORAGE_DIR ||
            path.resolve(process.cwd(), 'uploads/avatars');
        const filePath = path.join(storageDir, safeName);
        try {
            await access(filePath);
        } catch {
            throw new NotFoundException('Không tìm thấy ảnh đại diện');
        }

        const ext = path.extname(safeName).toLowerCase();
        const contentType = EXT_TO_MIME[ext] || 'application/octet-stream';
        return new StreamableFile(createReadStream(filePath), {
            type: contentType,
            disposition: `inline; filename="${safeName}"`,
        });
    }

    async createUser(data: Partial<UserResponseDto>): Promise<UserResponseDto> {
        let roleIds = data.role_ids || [];
        if (roleIds.length === 0 && this.roleService) {
            const defaultRole = await this.roleService.findRoleByCode('user');
            if (defaultRole?._id) {
                roleIds = [defaultRole._id.toString()];
            }
        }
        return this.databaseService.userRepository.create({
            email: data.email,
            firstName: data.firstName?.trim() || '',
            lastName: data.lastName?.trim() || '',
            phoneNumber: data.phoneNumber,
            avatar: data.avatar,
            password: data.password,
            role_ids: roleIds,
        }) as Promise<UserResponseDto>;
    }
}
