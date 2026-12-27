import 'dotenv/config';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { corsOrigins } from './lib/cors';
import { attachRequestId } from './lib/request-id';

export async function createApiApp() {
  const app = await NestFactory.create(AppModule);
  app.use(attachRequestId);
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({
    origin: corsOrigins(),
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'ETag', 'Content-Disposition', 'X-Evidence-Sha256', 'X-Evidence-Sources'],
  });
  return app;
}
