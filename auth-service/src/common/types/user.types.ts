export interface User {
    id: string;
    email: string;
    name?: string;
    firstName: string;
    lastName: string;
    phoneNumber: string | null;
    avatar: string | null;
    isVerified: boolean;
    role_ids?: string[];
    permissions?: string[];
    password: string;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
}

export interface IUserFindManyOptions {
    page: number;
    limit: number;
    search?: string;
    searchFields?: string[];
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    relations?: string[];
    customFilters?: Record<string, unknown>;
}

export interface IUserRepository {
    findById(id: string): Promise<User | null>;
    findByEmail(email: string): Promise<User | null>;
    create(data: Partial<User>): Promise<User>;
    update(id: string, data: Partial<User>): Promise<User | null>;
    softDelete(id: string): Promise<void>;
    findMany(options: IUserFindManyOptions): Promise<{
        data: User[];
        meta: {
            total: number;
            page: number;
            limit: number;
            totalPages: number;
        };
    }>;
    count(filters?: Record<string, unknown>): Promise<number>;
}

