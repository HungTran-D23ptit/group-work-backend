import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';

import { UserListDto } from '../dtos/user-list.dto';
import { UserAdminCreateDto, UserAdminUpdateDto } from '../dtos/user.admin.dto';
import { DatabaseService } from 'src/common/services/database.service';
import { HashService } from 'src/common/services/hash.service';
import { UserResponseDto } from '../dtos/user.response.dto';
import { QueryBuilderService } from 'src/common/services/query-builder.service';
import { RoleService } from 'src/modules/role/services/role.service';

@Injectable()
export class UserAdminService {
    constructor(
        private readonly databaseService: DatabaseService,
        private readonly queryBuilder: QueryBuilderService,
        private readonly hashService: HashService,
        @Optional() private readonly roleService?: RoleService,
    ) {}

    async listUsers(listDto: UserListDto) {
        return this.queryBuilder.findManyWithPagination<UserResponseDto>({
            model: 'user',
            dto: listDto,
            defaultSort: { field: 'createdAt', order: 'desc' },
            searchFields: ['firstName', 'lastName', 'email'],
        });
    }

    async createUser(dto: UserAdminCreateDto): Promise<UserResponseDto> {
        const existing = await this.databaseService.userRepository.findByEmail(dto.email);
        if (existing) {
            throw new ConflictException('Email này đã được đăng ký tài khoản');
        }

        let firstName = dto.firstName?.trim() || '';
        let lastName = dto.lastName?.trim() || '';
        if (!firstName && !lastName && dto.name) {
            const parts = dto.name.trim().split(/\s+/);
            firstName = parts[0] || '';
            lastName = parts.slice(1).join(' ');
        }

        let roleIds = dto.role_ids || [];
        if (roleIds.length === 0 && this.roleService) {
            const defaultRole = await this.roleService.findRoleByCode('user');
            if (defaultRole?._id) {
                roleIds = [defaultRole._id.toString()];
            }
        }

        const hashedPassword = this.hashService.createHash(dto.password);
        const created = await this.databaseService.userRepository.create({
            email: dto.email,
            firstName,
            lastName,
            phoneNumber: dto.phoneNumber ?? null,
            role_ids: roleIds,
            password: hashedPassword,
            isVerified: true,
        });

        return created as UserResponseDto;
    }

    async updateUser(userId: string, dto: UserAdminUpdateDto): Promise<UserResponseDto> {
        const user = await this.databaseService.userRepository.findById(userId);
        if (!user) {
            throw new NotFoundException('Không tìm thấy người dùng');
        }

        const updateData: Record<string, any> = {};
        if (dto.name !== undefined && dto.firstName === undefined && dto.lastName === undefined) {
            const parts = dto.name.trim().split(/\s+/);
            updateData.firstName = parts[0] || '';
            updateData.lastName = parts.slice(1).join(' ');
        } else {
            if (dto.firstName !== undefined) updateData.firstName = dto.firstName.trim();
            if (dto.lastName !== undefined) updateData.lastName = dto.lastName.trim();
        }

        if (dto.email !== undefined) updateData.email = dto.email;
        if (dto.phoneNumber !== undefined) updateData.phoneNumber = dto.phoneNumber || null;
        if (dto.role_ids !== undefined) updateData.role_ids = dto.role_ids;
        if (dto.password && dto.password.trim()) {
            updateData.password = this.hashService.createHash(dto.password.trim());
        }

        const updated = await this.databaseService.userRepository.update(userId, updateData);
        if (!updated) {
            throw new NotFoundException('Không tìm thấy người dùng');
        }
        return updated as UserResponseDto;
    }

    async deleteUser(userId: string): Promise<void> {
        const user = await this.databaseService.userRepository.findById(userId);

        if (!user) {
            throw new NotFoundException('Không tìm thấy người dùng');
        }

        await this.databaseService.userRepository.softDelete(userId);
    }
}
