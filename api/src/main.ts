import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));

  const cfg = app.get('CONFIG') as Record<string, string>;
  // Preserve Express 4 nested-query semantics after the security migration to Express 5.
  app.getHttpAdapter().getInstance().set('query parser', 'extended');
  if (cfg.TRUST_PROXY !== 'false') {
    const trustProxy = Number.isNaN(Number(cfg.TRUST_PROXY)) ? cfg.TRUST_PROXY : Number(cfg.TRUST_PROXY);
    app.getHttpAdapter().getInstance().set('trust proxy', trustProxy);
  }

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cookieParser(cfg.COOKIE_SECRET));
  app.setGlobalPrefix('api', { exclude: ['/health', '/metrics'] });

  app.enableCors({
    origin: cfg.CORS_ORIGINS.split(',').map((s) => s.trim()),
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  if (cfg.ENABLE_SWAGGER === 'true') {
    const swagger = new DocumentBuilder()
      .setTitle('Anilist API')
      .setVersion('0.1.0')
      .setDescription('Open, free, no-tier anime tracker & community connected to Bangumi.')
      .addBearerAuth()
      .addCookieAuth('refresh_token')
      .build();
    const doc = SwaggerModule.createDocument(app, swagger);
    SwaggerModule.setup('api/docs', app, doc, { jsonDocumentUrl: 'api/openapi.json' });
  }

  await app.listen(Number(cfg.PORT ?? 4000), process.env.API_LISTEN_HOST?.trim() || '0.0.0.0');
  // eslint-disable-next-line no-console
  console.log(`API listening on ${cfg.PUBLIC_BASE_URL}`);
}

bootstrap();
