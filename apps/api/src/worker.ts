import 'dotenv/config';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { InfrastructureModule } from './lib/infrastructure.module';
import { JobWorkerService } from './jobs/job-worker.service';
import { JobsModule } from './jobs/jobs.module';
import { GeoRadarModule } from './modules/georadar/georadar.module';
import { GeoRadarService } from './modules/georadar/georadar.service';

@Module({
  imports: [InfrastructureModule, JobsModule, GeoRadarModule],
})
export class WorkerModule {}

export async function startWorker() {
  if (!process.env.REDIS_URL) throw new Error('REDIS_URL is required for the worker');
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  app.get(JobWorkerService).start();
  app.get(GeoRadarService).startWorker();
  return app;
}

if (require.main === module) void startWorker();
