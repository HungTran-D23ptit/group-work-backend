import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export interface CacheNamespace {
    get<T = any>(key: string): Promise<T | undefined>;
    set(key: string, value: any, ttlSeconds?: number): Promise<void>;
    remove(key: string): Promise<void>;
}

@Injectable()
export class RedisCacheService implements OnModuleDestroy {
    private readonly logger = new Logger(RedisCacheService.name);
    private readonly redis: Redis | null = null;
    private readonly memoryFallback = new Map<string, { value: string; expiresAt?: number }>();
    private redisReady = false;

    constructor(private readonly configService: ConfigService) {
        const redisUrl =
            this.configService.get<string>('redis.url') ||
            process.env.REDIS_URL ||
            'redis://localhost:6379';

        try {
            this.redis = new Redis(redisUrl, {
                lazyConnect: true,
                maxRetriesPerRequest: 2,
                retryStrategy: (times: number) => (times > 3 ? null : Math.min(times * 200, 1000)),
            });

            this.redis.on('ready', () => {
                this.redisReady = true;
                this.logger.log(`Redis connected at ${redisUrl}`);
            });

            this.redis.on('error', (err) => {
                this.redisReady = false;
                this.logger.warn(`Redis unavailable (${err.message}), using in-memory fallback`);
            });

            this.redis.connect().catch(() => {
                this.redisReady = false;
            });
        } catch {
            this.redisReady = false;
        }
    }

    create(namespace: string): CacheNamespace {
        return {
            get: async <T = any>(key: string): Promise<T | undefined> => {
                const fullKey = `${namespace}:${key}`;
                if (this.redis && this.redisReady) {
                    const val = await this.redis.get(fullKey);
                    if (val === null) return undefined;
                    try {
                        return JSON.parse(val) as T;
                    } catch {
                        return val as unknown as T;
                    }
                }

                const item = this.memoryFallback.get(fullKey);
                if (!item) return undefined;
                if (item.expiresAt && item.expiresAt < Date.now()) {
                    this.memoryFallback.delete(fullKey);
                    return undefined;
                }
                try {
                    return JSON.parse(item.value) as T;
                } catch {
                    return item.value as unknown as T;
                }
            },

            set: async (key: string, value: any, ttlSeconds?: number): Promise<void> => {
                const fullKey = `${namespace}:${key}`;
                const serialized = typeof value === 'string' ? value : JSON.stringify(value);

                if (this.redis && this.redisReady) {
                    if (ttlSeconds && ttlSeconds > 0) {
                        await this.redis.set(fullKey, serialized, 'EX', ttlSeconds);
                    } else {
                        await this.redis.set(fullKey, serialized);
                    }
                    return;
                }

                this.memoryFallback.set(fullKey, {
                    value: serialized,
                    expiresAt: ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : undefined,
                });
            },

            remove: async (key: string): Promise<void> => {
                const fullKey = `${namespace}:${key}`;
                if (this.redis && this.redisReady) {
                    await this.redis.del(fullKey);
                    return;
                }
                this.memoryFallback.delete(fullKey);
            },
        };
    }

    async onModuleDestroy() {
        if (this.redis) {
            await this.redis.quit().catch(() => {});
        }
    }
}

