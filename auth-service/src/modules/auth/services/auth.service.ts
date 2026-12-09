import {
    BadRequestException,
    ConflictException,
    Inject,
    Injectable,
    NotFoundException,
    Optional,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy } from '@nestjs/microservices';
import { randomInt } from 'crypto';

import { HashService } from 'src/common/services/hash.service';
import { CacheNamespace, RedisCacheService } from 'src/common/services/redis-cache.service';

import { AuthLoginDto } from '../dtos/auth.login.dto';
import { AuthResponseDto } from '../dtos/auth.response.dto';
import { AuthSignupDto } from '../dtos/auth.signup.dto';
import { AuthForgotPasswordDto } from '../dtos/auth.forgot-password.dto';
import { AuthResetPasswordDto } from '../dtos/auth.reset-password.dto';
import { AuthChangePasswordDto } from '../dtos/auth.change-password.dto';
import { UserRegisteredEvent } from '../events/user-registered.event';
import { IAuthPayload, ITokenResponse, TokenType } from '../interfaces/auth.interface';
import { UserAuthService } from 'src/modules/user/services/user.auth.service';
import { RoleService } from 'src/modules/role/services/role.service';
import { MailerService } from './mailer.service';
import { RABBITMQ_CLIENT } from '../constants/auth.constants';

@Injectable()
export class AuthService {
    private readonly accessTokenSecret: string;
    private readonly refreshTokenSecret: string;
    private readonly accessTokenExp: string;
    private readonly refreshTokenExp: string;
    private readonly tokenBlocklist: CacheNamespace;
    private readonly otpResetPassword: CacheNamespace;
    private readonly otpExpireSeconds: number;

    constructor(
        private readonly configService: ConfigService,
        private readonly jwtService: JwtService,
        private readonly hashService: HashService,
        private readonly userAuthService: UserAuthService,
        private readonly mailerService: MailerService,
        private readonly redisCache: RedisCacheService,
        @Optional() private readonly roleService?: RoleService,
        @Optional() @Inject(RABBITMQ_CLIENT) private readonly rmqClient?: ClientProxy,
    ) {
        this.accessTokenSecret = this.configService.get<string>('auth.accessToken.secret') ?? '';
        this.refreshTokenSecret = this.configService.get<string>('auth.refreshToken.secret') ?? '';
        this.accessTokenExp =
            this.configService.get<string>('auth.accessToken.expirationTime') ?? '1d';
        this.refreshTokenExp =
            this.configService.get<string>('auth.refreshToken.expirationTime') ?? '7d';
        this.tokenBlocklist = this.redisCache.create('token-block-list');
        this.otpResetPassword = this.redisCache.create('reset-password-code');
        this.otpExpireSeconds = parseInt(process.env.REGISTER_OTP_EXPIRE_IN || '300', 10);
    }

    private async resolveUserPermissions(user: any): Promise<string[]> {
        if (!this.roleService) return [];
        if (user.role_ids && user.role_ids.length > 0) {
            return this.roleService.getPermissionsByRoleIds(user.role_ids);
        }
        return this.roleService.getPermissionsByRoleCode('user');
    }

    async verifyToken(accessToken: string): Promise<any> {
        const cleanToken = accessToken.replace(/^Bearer\s+/i, '').trim();
        const isRevoked = await this.tokenBlocklist.get(cleanToken);
        if (isRevoked) {
            throw new UnauthorizedException('Phiên đăng nhập này đã bị thu hồi');
        }

        const payload = await this.jwtService
            .verifyAsync<IAuthPayload>(cleanToken, { secret: this.accessTokenSecret })
            .catch((error: unknown) => {
                if (
                    error instanceof Error &&
                    ['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(error.name)
                ) {
                    throw new UnauthorizedException('Mã xác thực JWT không hợp lệ hoặc đã hết hạn');
                }
                throw error;
            });
        if (payload.tokenType && payload.tokenType !== TokenType.ACCESS_TOKEN) {
            throw new UnauthorizedException('Yêu cầu cung cấp JWT Access Token');
        }

        const user = await this.userAuthService.getUserProfile(payload.id);
        if (!user) {
            throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị vô hiệu hóa');
        }

        const permissions = await this.resolveUserPermissions(user);

        return {
            ...payload,
            ...user,
            permissions,
        };
    }

    async generateTokens(user: IAuthPayload): Promise<ITokenResponse> {
        const [accessToken, refreshToken] = await Promise.all([
            this.jwtService.signAsync(
                { id: user.id, permissions: user.permissions || [], tokenType: TokenType.ACCESS_TOKEN },
                { secret: this.accessTokenSecret, expiresIn: this.accessTokenExp },
            ),
            this.jwtService.signAsync(
                { id: user.id, tokenType: TokenType.REFRESH_TOKEN },
                { secret: this.refreshTokenSecret, expiresIn: this.refreshTokenExp },
            ),
        ]);

        return { accessToken, refreshToken };
    }

    async refreshTokens(userId: string): Promise<ITokenResponse> {
        const user = await this.userAuthService.getUserProfile(userId);
        if (!user) {
            throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị vô hiệu hóa');
        }
        const permissions = await this.resolveUserPermissions(user);
        return this.generateTokens({ id: user.id, permissions });
    }

    async login(data: AuthLoginDto): Promise<AuthResponseDto> {
        const { email, password } = data;
        const user = await this.userAuthService.getUserProfileByEmail(email);

        if (!user) {
            throw new UnauthorizedException('Tài khoản hoặc mật khẩu không chính xác');
        }

        const isPasswordValid = this.hashService.match(user.password, password);
        if (!isPasswordValid) {
            throw new UnauthorizedException('Tài khoản hoặc mật khẩu không chính xác');
        }

        const permissions = await this.resolveUserPermissions(user);
        const tokens = await this.generateTokens({ id: user.id, permissions });

        return { ...tokens, user: { ...user, permissions } };
    }

    async signup(data: AuthSignupDto): Promise<AuthResponseDto> {
        const { email, firstName, lastName, name, avatar, password } = data;
        const existingUser = await this.userAuthService.getUserProfileByEmail(email);

        if (existingUser) {
            throw new ConflictException('Email này đã được đăng ký tài khoản');
        }

        let resolvedFirstName = firstName?.trim() || '';
        let resolvedLastName = lastName?.trim() || '';
        if (!resolvedFirstName && !resolvedLastName && name) {
            const parts = name.trim().split(/\s+/);
            resolvedFirstName = parts[0] || '';
            resolvedLastName = parts.slice(1).join(' ');
        }

        const hashedPassword = this.hashService.createHash(password);
        const createdUser = await this.userAuthService.createUser({
            email,
            firstName: resolvedFirstName,
            lastName: resolvedLastName,
            avatar: avatar ?? null,
            password: hashedPassword,
        });

        if (!createdUser?.id) {
            throw new Error('Failed to create user');
        }

        if (this.rmqClient) {
            try {
                const event: UserRegisteredEvent = {
                    userId: createdUser.id,
                    email: createdUser.email,
                    firstName: createdUser.firstName,
                    createdAt: createdUser.createdAt.toISOString(),
                };
                this.rmqClient.emit('user.registered', event);
            } catch {
            }
        }

        const permissions = await this.resolveUserPermissions(createdUser);
        const tokens = await this.generateTokens({
            id: createdUser.id,
            permissions,
        });

        return { ...tokens, user: { ...createdUser, permissions } };
    }

    async revokeSession(token: string) {
        if (!token) {
            throw new BadRequestException('Token không được để trống');
        }

        const cleanToken = token.replace(/^Bearer\s+/i, '').trim();
        const decoded = this.jwtService.decode(cleanToken) as { exp?: number } | null;

        let ttlSeconds = 86400;
        if (decoded && decoded.exp) {
            const now = Math.floor(Date.now() / 1000);
            ttlSeconds = Math.max(decoded.exp - now, 1);
        }

        await this.tokenBlocklist.set(cleanToken, 'revoked', ttlSeconds);

        return {
            success: true,
            message: 'Phiên đăng nhập đã được thu hồi thành công',
        };
    }

    async forgotPassword(dto: AuthForgotPasswordDto) {
        const user = await this.userAuthService.getUserProfileByEmail(dto.email);
        if (!user) {
            return {
                message:
                    'Nếu email tồn tại trong hệ thống, mã xác thực đặt lại mật khẩu đã được gửi đi.',
            };
        }

        let code: string;
        let existing: any;
        do {
            code = randomInt(100000, 1000000).toString();
            existing = await this.otpResetPassword.get(code);
        } while (existing);

        await this.otpResetPassword.set(
            code,
            {
                userId: user.id,
                email: user.email,
            },
            this.otpExpireSeconds,
        );

        const displayName = `${user.firstName} ${user.lastName}`.trim() || user.email;
        const expiredMinutes = Math.round(this.otpExpireSeconds / 60);
        await this.mailerService.sendPasswordResetEmail(
            user.email,
            displayName,
            code,
            expiredMinutes,
        );

        return {
            message:
                'Mã OTP đặt lại mật khẩu đã được gửi đến email của bạn. Vui lòng kiểm tra hộp thư.',
            code,
            expireIn: this.otpExpireSeconds,
        };
    }

    async resetPassword(dto: AuthResetPasswordDto) {
        const otpCode = dto.code || dto.token;
        if (!otpCode) {
            throw new BadRequestException('Vui lòng cung cấp mã OTP xác thực');
        }

        const cachedData = await this.otpResetPassword.get<{
            userId: string;
            email: string;
        }>(otpCode);

        if (!cachedData || !cachedData.userId) {
            throw new BadRequestException(
                'Mã OTP không hợp lệ hoặc đã hết hạn hiệu lực',
            );
        }

        const hashedPassword = this.hashService.createHash(dto.newPassword);
        await this.userAuthService.updatePassword(cachedData.userId, hashedPassword);
        await this.otpResetPassword.remove(otpCode);

        return {
            message:
                'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại với mật khẩu mới.',
        };
    }

    async changePassword(
        userId: string,
        dto: AuthChangePasswordDto,
        currentToken?: string,
    ) {
        const user = await this.userAuthService.getUserProfile(userId);
        if (!user) {
            throw new NotFoundException('Người dùng không tồn tại');
        }

        const isOldValid = this.hashService.match(user.password, dto.oldPassword);
        if (!isOldValid) {
            throw new BadRequestException('Mật khẩu hiện tại không chính xác');
        }

        if (dto.oldPassword === dto.newPassword) {
            throw new BadRequestException(
                'Mật khẩu mới không được trùng với mật khẩu cũ',
            );
        }

        const hashedPassword = this.hashService.createHash(dto.newPassword);
        await this.userAuthService.updatePassword(userId, hashedPassword);

        if (currentToken) {
            await this.revokeSession(currentToken);
        }

        return {
            message: 'Đổi mật khẩu thành công',
        };
    }
}
