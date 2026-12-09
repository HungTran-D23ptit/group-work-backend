import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';

import { CommonModule } from 'src/common/common.module';
import { AuthModule } from 'src/modules/auth/auth.module';
import { UserModule } from 'src/modules/user/user.module';
import { RoleModule } from 'src/modules/role/role.module';

import { AppController } from './app.controller';

@Module({
    imports: [
        TerminusModule,
        MongooseModule.forRootAsync({
            inject: [ConfigService],
            useFactory: (configService: ConfigService) => ({
                uri:
                    configService.get<string>('MONGO_URI') ||
                    process.env.MONGO_URI ||
                    'mongodb://dev:dev@localhost:27017/ptit_groupwork_auth?authSource=admin',
            }),
        }),
        CommonModule,
        UserModule,
        AuthModule,
        RoleModule,
    ],
    controllers: [AppController],
})
export class AppModule {}
