import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';

import { CommonModule } from 'src/common/common.module';
import { AuthPublicController } from './controllers/auth.public.controller';
import { AuthService } from './services/auth.service';
import { MailerService } from './services/mailer.service';
import { UserModule } from '../user/user.module';
import { RoleModule } from '../role/role.module';

@Module({
    imports: [
        JwtModule.register({}),
        PassportModule.register({ session: false }),
        CommonModule,
        UserModule,
        RoleModule,
    ],
    controllers: [AuthPublicController],
    providers: [AuthService, MailerService],
    exports: [AuthService],
})
export class AuthModule {}
