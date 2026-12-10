import { createApiApp } from './api-app';
import { JobWorkerService } from './jobs/job-worker.service';

async function bootstrap() {
  const app = await createApiApp();
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port, process.env.HOST ?? '0.0.0.0');
  if (process.env.RUN_EMBEDDED_WORKER === 'true') {
    app.get(JobWorkerService).start();
  }
}

void bootstrap();
