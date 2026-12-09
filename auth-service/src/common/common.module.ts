import { join } from 'path';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { PassportModule } from '@nestjs/passport';
import { AcceptLanguageResolver, I18nModule, QueryResolver } from 'nestjs-i18n';
import Joi from 'joi';
import { CacheModule } from '@nestjs/cache-manager';

import configs from './config';
import { AuthJwtAccessGuard } from './guards/jwt.access.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { ResponseInterceptor } from './interceptors/response.interceptor';
import { AuthJwtAccessStrategy } from './providers/jwt.access.strategy';
import { AuthJwtRefreshStrategy } from './providers/jwt.refresh.strategy';
import { HashService } from './services/hash.service';
import { DatabaseService } from './services/database.service';
import { RedisCacheService } from './services/redis-cache.service';
import { ResponseExceptionFilter } from './filters/exception.filter';
import { RequestMiddleware } from './middlewares/request.middleware';
import { QueryBuilderService } from './services/query-builder.service';
import { UserEntity, UserSchema } from 'src/modules/user/schemas/user.schema';

@Module({
    imports: [
        ConfigModule.forRoot({
            load: configs,
            isGlobal: true,
            cache: true,
            envFilePath: ['.env', '../.env'],
            expandVariables: true,
            validationSchema: Joi.object({
                NODE_ENV: Joi.string()
                    .valid('development', 'staging', 'production', 'local')
                    .default('development'),
                APP_NAME: Joi.string().default('Auth Service'),
                APP_DEBUG: Joi.boolean().truthy('true').falsy('false').default(false),
                APP_CORS_ORIGINS: Joi.string().default('http://localhost:3000,http://localhost:5173'),
                HTTP_ENABLE: Joi.boolean().truthy('true').falsy('false').default(true),
                HTTP_HOST: Joi.string().default('0.0.0.0'),
                HTTP_PORT: Joi.number().port().default(9001),
                HTTP_VERSIONING_ENABLE: Joi.boolean().truthy('true').falsy('false').default(false),
                HTTP_VERSION: Joi.number().valid(1, 2).default(1),
                SENTRY_DSN: Joi.string().allow('').optional(),
                MONGO_URI: Joi.string()
                    .default('mongodb://dev:dev@localhost:27017/ptit_groupwork_auth?authSource=admin'),
                DATABASE_URL: Joi.string().allow('').optional(),
                ACCESS_TOKEN_SECRET_KEY: Joi.string()
                    .min(16)
                    .default('ptit_groupwork_super_secret_jwt_key_2026'),
                ACCESS_TOKEN_EXPIRED: Joi.string().default('1d'),
                REFRESH_TOKEN_SECRET_KEY: Joi.string()
                    .min(16)
                    .default('ptit_groupwork_refresh_secret_key_2026'),
                REFRESH_TOKEN_EXPIRED: Joi.string().default('7d'),
                REDIS_URL: Joi.string().default('redis://localhost:6379'),
                REDIS_KEY_PREFIX: Joi.string().default('auth:'),
                REDIS_TTL: Joi.number().default(3600),
                GRPC_URL: Joi.string().default('0.0.0.0:50051'),
                GRPC_PACKAGE: Joi.string().default('auth'),
                RABBITMQ_URL: Joi.string().allow('').optional(),
                RABBITMQ_QUEUE: Joi.string().default('auth_worker_queue'),
            }),
        }),
        MongooseModule.forFeature([{ name: UserEntity.name, schema: UserSchema }]),
        CacheModule.register({
            isGlobal: true,
        }),
        PassportModule.register({
            defaultStrategy: 'jwt',
            session: false,
        }),
        I18nModule.forRoot({
            fallbackLanguage: 'en',
            loaderOptions: {
                path: join(__dirname, '../languages/'),
                watch: process.env.NODE_ENV === 'development',
            },
            resolvers: [{ use: QueryResolver, options: ['lang'] }, AcceptLanguageResolver],
        }),
    ],
    providers: [
        DatabaseService,
        HashService,
        RedisCacheService,
        QueryBuilderService,
        AuthJwtAccessStrategy,
        AuthJwtRefreshStrategy,
        {
            provide: APP_INTERCEPTOR,
            useClass: ResponseInterceptor,
        },
        {
            provide: APP_FILTER,
            useClass: ResponseExceptionFilter,
        },
        {
            provide: APP_GUARD,
            useClass: AuthJwtAccessGuard,
        },
        {
            provide: APP_GUARD,
            useClass: PermissionsGuard,
        },
    ],
    exports: [
        DatabaseService,
        HashService,
        RedisCacheService,
        QueryBuilderService,
        AuthJwtAccessStrategy,
        AuthJwtRefreshStrategy,
    ],
})
export class CommonModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(RequestMiddleware).forRoutes('*');
    }
}
