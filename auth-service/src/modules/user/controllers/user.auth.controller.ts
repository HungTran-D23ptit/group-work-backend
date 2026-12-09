import {
    Body,
    Controller,
    Get,
    Param,
    Post,
    Put,
    StreamableFile,
    UploadedFile,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
    ApiBearerAuth,
    ApiBody,
    ApiConsumes,
    ApiOkResponse,
    ApiOperation,
    ApiTags,
} from '@nestjs/swagger';

import { UserAuthService, UploadedAvatarFile } from '../services/user.auth.service';
import { MessageKey } from 'src/common/decorators/message.decorator';
import { AuthUser } from 'src/common/decorators/auth-user.decorator';
import { PublicRoute } from 'src/common/decorators/public.decorator';
import { SwaggerResponse } from 'src/common/dtos/api-response.dto';

import { UserResponseDto } from '../dtos/user.response.dto';
import { UserUpdateDto } from '../dtos/user.update.dto';

@ApiTags('user.auth')
@Controller({ version: '1', path: '/user' })
export class UserAuthController {
    constructor(private readonly userAuthService: UserAuthService) {}

    @ApiBearerAuth('accessToken')
    @Get('profile')
    @MessageKey('user.success.get', UserResponseDto)
    @ApiOperation({
        summary: 'Xem hồ sơ cá nhân',
        description: 'Truy xuất thông tin hồ sơ người dùng hiện tại',
    })
    @ApiOkResponse({
        description: 'Lấy thông tin hồ sơ thành công',
        type: SwaggerResponse(UserResponseDto),
    })
    async getUserProfile(@AuthUser('id') userId: string): Promise<UserResponseDto> {
        return this.userAuthService.getUserProfile(userId);
    }

    @ApiBearerAuth('accessToken')
    @Put('profile')
    @MessageKey('user.success.update', UserResponseDto)
    @ApiOperation({
        summary: 'Cập nhật hồ sơ cá nhân',
        description: 'Cập nhật thông tin cá nhân người dùng hiện tại',
    })
    @ApiOkResponse({
        description: 'Cập nhật hồ sơ thành công',
        type: SwaggerResponse(UserResponseDto),
    })
    async updateUserProfile(
        @AuthUser('id') userId: string,
        @Body() updateDto: UserUpdateDto,
    ): Promise<UserResponseDto> {
        return this.userAuthService.updateUserProfile(userId, updateDto);
    }

    @ApiBearerAuth('accessToken')
    @Post('profile/avatar')
    @MessageKey('Cập nhật ảnh đại diện thành công', UserResponseDto)
    @UseInterceptors(
        FileInterceptor('file', {
            limits: { fileSize: 5 * 1024 * 1024 },
        }),
    )
    @ApiConsumes('multipart/form-data')
    @ApiBody({
        schema: {
            type: 'object',
            required: ['file'],
            properties: {
                file: { type: 'string', format: 'binary' },
            },
        },
    })
    @ApiOperation({
        summary: 'Tải lên ảnh đại diện cá nhân',
        description: 'Tải tệp ảnh (JPG, PNG, WEBP, GIF tối đa 5MB) và gắn làm ảnh đại diện',
    })
    @ApiOkResponse({
        description: 'Cập nhật ảnh đại diện thành công',
        type: SwaggerResponse(UserResponseDto),
    })
    async uploadAvatar(
        @AuthUser('id') userId: string,
        @UploadedFile() file: UploadedAvatarFile | undefined,
    ): Promise<UserResponseDto> {
        return this.userAuthService.uploadAvatar(userId, file);
    }

    @PublicRoute()
    @Get('avatar/:fileName')
    @ApiOperation({
        summary: 'Xem tệp ảnh đại diện đã tải lên',
    })
    async getAvatar(@Param('fileName') fileName: string): Promise<StreamableFile> {
        return this.userAuthService.getAvatarFile(fileName);
    }
}
