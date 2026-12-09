import * as path from 'path';
import * as dotenv from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('Workspace Service')
    .setDescription(
      'APIs quản lý Không gian làm việc, Tùy chọn cá nhân, Dự án, Chính sách minh chứng, Thành viên, Phân quyền & Lời mời',
    )
    .setVersion('1.1')
    .addTag('Workspaces & Preferences')
    .addTag('Projects & Policies')
    .addTag('Project Roles & Permissions')
    .addTag('Project Members & Permissions')
    .addTag('Project Invitations')
    .addTag('Health')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  const port = process.env.PORT || 3001;
  await app.listen(port, '0.0.0.0');
}

bootstrap();
