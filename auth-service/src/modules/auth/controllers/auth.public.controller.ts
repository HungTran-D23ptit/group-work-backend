import { Body, Controller, Get, Headers, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';

import { AuthUser } from 'src/common/decorators/auth-user.decorator';
import { MessageKey } from 'src/common/decorators/message.decorator';
import { PublicRoute } from 'src/common/decorators/public.decorator';
import { AuthJwtRefreshGuard } from 'src/common/guards/jwt.refresh.guard';
import { SwaggerResponse } from 'src/common/dtos/api-response.dto';

import { AuthLoginDto } from '../dtos/auth.login.dto';
import { AuthRefreshResponseDto, AuthResponseDto } from '../dtos/auth.response.dto';
import { AuthSignupDto } from '../dtos/auth.signup.dto';
import { AuthForgotPasswordDto } from '../dtos/auth.forgot-password.dto';
import { AuthResetPasswordDto } from '../dtos/auth.reset-password.dto';
import { AuthChangePasswordDto } from '../dtos/auth.change-password.dto';
import { IAuthPayload } from '../interfaces/auth.interface';
import { AuthService } from '../services/auth.service';

@ApiTags('auth.public')
@Controller({ version: '1', path: '/auth' })
export class AuthPublicController {
    constructor(private readonly authService: AuthService) {}

    @PublicRoute()
    @Post('login')
    @MessageKey('auth.success.login', AuthResponseDto)
    @ApiOperation({
        summary: 'User login',
        description: 'Authenticate user with email and password',
    })
    @ApiResponse({
        status: 201,
        description: 'User successfully authenticated',
        type: SwaggerResponse(AuthResponseDto),
    })
    login(@Body() payload: AuthLoginDto): Promise<AuthResponseDto> {
        return this.authService.login(payload);
    }

    @PublicRoute()
    @Post('signup')
    @MessageKey('auth.success.signup', AuthResponseDto)
    @ApiOperation({
        summary: 'User registration',
        description: 'Create a new user account',
    })
    @ApiResponse({
        status: 201,
        description: 'User successfully created and authenticated',
        type: SwaggerResponse(AuthResponseDto),
    })
    signup(@Body() payload: AuthSignupDto): Promise<AuthResponseDto> {
        return this.authService.signup(payload);
    }

    @PublicRoute()
    @Post('register')
    @MessageKey('auth.success.signup', AuthResponseDto)
    @ApiOperation({
        summary: 'User registration (alias)',
        description: 'Create a new user account and return tokens',
    })
    @ApiResponse({
        status: 201,
        description: 'User successfully created and authenticated',
        type: SwaggerResponse(AuthResponseDto),
    })
    register(@Body() payload: AuthSignupDto): Promise<AuthResponseDto> {
        return this.authService.signup(payload);
    }

    @UseGuards(AuthJwtRefreshGuard)
    @PublicRoute()
    @Get('refresh')
    @MessageKey('auth.success.refresh', AuthRefreshResponseDto)
    @ApiOperation({
        summary: 'Refresh tokens',
        description: 'Generate new access and refresh tokens using refresh token',
    })
    @ApiResponse({
        status: 200,
        description: 'Tokens successfully refreshed',
        type: SwaggerResponse(AuthRefreshResponseDto),
    })
    refreshTokens(@AuthUser() user: IAuthPayload): Promise<AuthRefreshResponseDto> {
        return this.authService.refreshTokens(user.id);
    }

    @PublicRoute()
    @Post('logout')
    @MessageKey('Đăng xuất thành công')
    @ApiBearerAuth('accessToken')
    @ApiOperation({
        summary: 'Logout and revoke session',
        description: 'Revoke current JWT access token into Redis blocklist',
    })
    logout(@Headers('authorization') authHeader: string) {
        if (!authHeader) {
            throw new UnauthorizedException('Thiếu mã JWT access token');
        }
        return this.authService.revokeSession(authHeader);
    }

    @PublicRoute()
    @Post('revoke')
    @MessageKey('Thu hồi phiên đăng nhập thành công')
    @ApiBearerAuth('accessToken')
    @ApiOperation({
        summary: 'Revoke JWT session',
        description: 'Add JWT access token to Redis blocklist',
    })
    revoke(@Headers('authorization') authHeader: string) {
        if (!authHeader) {
            throw new UnauthorizedException('Thiếu mã JWT access token');
        }
        return this.authService.revokeSession(authHeader);
    }

    @PublicRoute()
    @Get('verify')
    @MessageKey('Xác thực token thành công')
    @ApiBearerAuth('accessToken')
    @ApiOperation({
        summary: 'Verify JWT token',
        description: 'Check JWT validity and Redis token blocklist status',
    })
    async verify(@Headers('authorization') authHeader: string) {
        if (!authHeader) {
            throw new UnauthorizedException('Thiếu mã JWT access token');
        }
        const payload = await this.authService.verifyToken(authHeader);
        return {
            valid: true,
            user: payload,
        };
    }

    @PublicRoute()
    @Post('forgot-password')
    @MessageKey('Đã gửi mã OTP khôi phục mật khẩu qua email')
    @ApiOperation({
        summary: 'Request password reset',
        description: 'Generate 6-digit OTP in Redis and send password reset email',
    })
    forgotPassword(@Body() payload: AuthForgotPasswordDto) {
        return this.authService.forgotPassword(payload);
    }

    @PublicRoute()
    @Post('reset-password')
    @MessageKey('Đặt lại mật khẩu thành công')
    @ApiOperation({
        summary: 'Reset password with OTP',
        description: 'Verify OTP code from Redis and set a new password',
    })
    resetPassword(@Body() payload: AuthResetPasswordDto) {
        return this.authService.resetPassword(payload);
    }

    @ApiBearerAuth('accessToken')
    @Post('change-password')
    @MessageKey('Đổi mật khẩu thành công')
    @ApiOperation({
        summary: 'Change password for logged-in user',
        description: 'Verify old password, update new password, and revoke current session',
    })
    changePassword(
        @AuthUser('id') userId: string,
        @Headers('authorization') authHeader: string,
        @Body() payload: AuthChangePasswordDto,
    ) {
        return this.authService.changePassword(userId, payload, authHeader);
    }
}
