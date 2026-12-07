import 'dotenv/config';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { InfrastructureModule } from './lib/infrastructure.module';
import { GeoRadarQueue } from './modules/georadar/georadar.queue';
import { GeoRadarService } from './modules/georadar/georadar.service';

@Module({
  imports: [InfrastructureModule],
  providers: [GeoRadarQueue, GeoRadarService],
})
class WorkerModule {}

async function bootstrap() {
  if (!process.env.REDIS_URL) throw new Error('REDIS_URL is required for the worker');
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  app.get(GeoRadarService).startWorker();
}

void bootstrap();
