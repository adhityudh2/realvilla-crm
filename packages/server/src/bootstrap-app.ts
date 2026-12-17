import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { env } from './config/env';

export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log', ...(env.LOG_LEVEL === 'debug' ? (['debug'] as const) : [])],
    rawBody: true,
  });
  return configureApp(app);
}

/** Middleware and settings shared by the server and the tests. */
export function configureApp(app: NestExpressApplication): INestApplication {
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  const origins = [env.FRONT_URL, ...env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)];
  app.enableCors({ origin: origins, credentials: true });
  app.enableShutdownHooks();
  return app;
}
