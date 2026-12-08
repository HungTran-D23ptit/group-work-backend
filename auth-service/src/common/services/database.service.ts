import { Injectable, OnModuleDestroy, OnModuleInit, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { HealthIndicatorResult } from '@nestjs/terminus';
import { Connection, Model, Types } from 'mongoose';
import { IUserFindManyOptions, IUserRepository, User } from 'src/common/types/user.types';
import { UserDocument, UserEntity } from 'src/modules/user/schemas/user.schema';
import { HashService } from './hash.service';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(DatabaseService.name);
    private readonly _userRepository: IUserRepository;

    constructor(
        @InjectModel(UserEntity.name) private readonly userModel: Model<UserDocument>,
        @InjectConnection() private readonly connection: Connection,
        private readonly hashService: HashService,
    ) {
        this._userRepository = {
            findById: async (id: string): Promise<User | null> => {
                const doc = await this.userModel.findOne({ _id: id, deletedAt: null }).exec();
                return doc ? this.mapDocToUser(doc) : null;
            },
            findByEmail: async (email: string): Promise<User | null> => {
                const doc = await this.userModel
                    .findOne({ email: email.toLowerCase().trim(), deletedAt: null })
                    .exec();
                return doc ? this.mapDocToUser(doc) : null;
            },
            create: async (data: Partial<User>): Promise<User> => {
                const created = await this.userModel.create({
                    email: data.email?.toLowerCase().trim(),
                    firstName: data.firstName ?? '',
                    lastName: data.lastName ?? '',
                    phoneNumber: data.phoneNumber ?? null,
                    avatar: data.avatar ?? null,
                    isVerified: data.isVerified ?? true,
                    role_ids: (data.role_ids ?? [])
                        .filter((id) => Types.ObjectId.isValid(id))
                        .map((id) => new Types.ObjectId(id)),
                    password: data.password,
                });
                return this.mapDocToUser(created);
            },
            update: async (id: string, data: Partial<User>): Promise<User | null> => {
                const updatePayload: Record<string, unknown> = {};
                if (data.firstName !== undefined) updatePayload.firstName = data.firstName;
                if (data.lastName !== undefined) updatePayload.lastName = data.lastName;
                if (data.email !== undefined) updatePayload.email = data.email.toLowerCase().trim();
                if (data.phoneNumber !== undefined) updatePayload.phoneNumber = data.phoneNumber;
                if (data.avatar !== undefined) updatePayload.avatar = data.avatar;
                if (data.isVerified !== undefined) updatePayload.isVerified = data.isVerified;
                if (data.role_ids !== undefined) {
                    updatePayload.role_ids = data.role_ids
                        .filter((rid) => Types.ObjectId.isValid(rid))
                        .map((rid) => new Types.ObjectId(rid));
                }
                if (data.password !== undefined) updatePayload.password = data.password;

                const updated = await this.userModel
                    .findOneAndUpdate(
                        { _id: id, deletedAt: null },
                        { $set: updatePayload },
                        { new: true },
                    )
                    .exec();
                return updated ? this.mapDocToUser(updated) : null;
            },
            softDelete: async (id: string): Promise<void> => {
                await this.userModel.findByIdAndUpdate(id, { $set: { deletedAt: new Date() } }).exec();
            },
            findMany: async (options: IUserFindManyOptions) => {
                const { page, limit, search, searchFields, sortBy = 'createdAt', sortOrder = 'desc', customFilters = {} } = options;
                const query: Record<string, any> = { deletedAt: null };

                if (search && searchFields && searchFields.length > 0) {
                    query.$or = searchFields.map((field) => ({
                        [field]: { $regex: search, $options: 'i' },
                    }));
                }

                for (const [key, value] of Object.entries(customFilters)) {
                    if (value !== undefined) {
                        query[key] = value;
                    }
                }

                const skip = (page - 1) * limit;
                const sort: Record<string, 1 | -1> = { [sortBy]: sortOrder === 'asc' ? 1 : -1 };

                const [docs, total] = await Promise.all([
                    this.userModel.find(query).sort(sort).skip(skip).limit(limit).exec(),
                    this.userModel.countDocuments(query).exec(),
                ]);

                return {
                    data: docs.map((doc) => this.mapDocToUser(doc)),
                    meta: {
                        total,
                        page,
                        limit,
                        totalPages: Math.ceil(total / limit),
                    },
                };
            },
            count: async (filters?: Record<string, unknown>): Promise<number> => {
                return this.userModel.countDocuments({ deletedAt: null, ...(filters || {}) }).exec();
            },
        };
    }

    private mapDocToUser(doc: UserDocument): User {
        const fullName = [doc.firstName, doc.lastName].filter(Boolean).join(' ').trim();
        const roleIds = (doc.role_ids || []).map((rid: any) => rid.toString());
        return {
            id: doc._id.toString(),
            email: doc.email,
            name: fullName || doc.firstName || '',
            firstName: doc.firstName,
            lastName: doc.lastName,
            phoneNumber: doc.phoneNumber ?? null,
            avatar: doc.avatar ?? null,
            isVerified: doc.isVerified,
            role_ids: roleIds,
            password: doc.password,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
            deletedAt: doc.deletedAt ?? null,
        };
    }

    get userRepository(): IUserRepository {
        return this._userRepository;
    }

    async onModuleInit(): Promise<void> {
        try {
            await this.seedDefaultUsers();
            this.logger.log('MongoDB database connection established');
        } catch (error) {
            this.logger.error('Failed to initialize database', error);
        }
    }

    private async seedDefaultUsers(): Promise<void> {
        const adminEmail = 'admin@ptit.edu.vn';
        const existingAdmin = await this._userRepository.findByEmail(adminEmail);
        if (!existingAdmin) {
            await this._userRepository.create({
                email: adminEmail,
                firstName: 'Quản trị viên',
                lastName: 'PTIT',
                password: this.hashService.createHash('Admin123@'),
                isVerified: true,
                avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb',
            });
            this.logger.log(`Seeded default admin user: ${adminEmail}`);
        }
    }

    async onModuleDestroy(): Promise<void> {
        try {
            await this.connection.close();
            this.logger.log('Database connection closed');
        } catch (error) {
            this.logger.error('Error closing database connection', error);
        }
    }

    async isHealthy(): Promise<HealthIndicatorResult> {
        try {
            await this.userModel.countDocuments().exec();
            return {
                database: {
                    status: 'up',
                    connection: 'active',
                },
            };
        } catch (error: any) {
            this.logger.error('Database health check failed', error);
            return {
                database: {
                    status: 'down',
                    connection: 'failed',
                    error: error.message,
                },
            };
        }
    }
}
