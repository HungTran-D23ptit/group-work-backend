import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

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
    .setTitle('Board Service (Work)')
    .setDescription(
      'Kanban, tasks, My Tasks, Timeline, project alerts and progress, checklist, labels, comments, requirements, evidence, task result review, and document library APIs',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addTag('Health')
    .addTag('Work - Tasks')
    .addTag('Work - My Tasks')
    .addTag('Work - Timeline')
    .addTag('Work - Alerts and Progress')
    .addTag('Work - Kanban')
    .addTag('Work - Checklist')
    .addTag('Work - Labels')
    .addTag('Work - Comments')
    .addTag('Work - Requirements and Evidence')
    .addTag('Work - Task Results')
    .addTag('Work - Document Library')
    .addTag('Internal - Work Objects')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  const port = process.env.PORT || 3002;
  await app.listen(port);
}

bootstrap();
