import { createApiApp } from './api-app';
import { JobWorkerService } from './jobs/job-worker.service';
import { GeoRadarService } from './modules/georadar/georadar.service';

async function bootstrap() {
  const app = await createApiApp();
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port);
  if (process.env.RUN_EMBEDDED_WORKER === 'true') {
    app.get(JobWorkerService).start();
    app.get(GeoRadarService).startWorker();
  }
}

void bootstrap();
