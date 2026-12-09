import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { CacheNamespace, RedisCacheService } from 'src/common/services/redis-cache.service';
import { IAuthPayload, TokenType } from 'src/modules/auth/interfaces/auth.interface';

@Injectable()
export class AuthJwtAccessStrategy extends PassportStrategy(Strategy, 'jwt-access') {
    private readonly tokenBlocklist: CacheNamespace;

    constructor(
        private readonly configService: ConfigService,
        private readonly redisCache: RedisCacheService,
    ) {
        super({
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false,
            secretOrKey: configService.get<string>('auth.accessToken.secret'),
            passReqToCallback: true,
        });
        this.tokenBlocklist = this.redisCache.create('token-block-list');
    }

    async validate(req: Request, payload: IAuthPayload): Promise<IAuthPayload> {
        const rawHeader = req.headers?.authorization || '';
        const token = rawHeader.replace(/^Bearer\s+/i, '').trim();
        if (token) {
            const isRevoked = await this.tokenBlocklist.get(token);
            if (isRevoked) {
                throw new UnauthorizedException('Session has been revoked');
            }
        }

        if (!payload) {
            throw new UnauthorizedException('Invalid token payload');
        }

        if (payload.tokenType !== TokenType.ACCESS_TOKEN) {
            throw new UnauthorizedException('Invalid token type');
        }

        if (!payload.id) {
            throw new UnauthorizedException('Invalid token structure');
        }

        return {
            id: payload.id,
            permissions: payload.permissions || [],
            tokenType: payload.tokenType,
        };
    }
}
