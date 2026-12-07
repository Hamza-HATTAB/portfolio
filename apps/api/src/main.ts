import { createApiApp } from './api-app';

async function bootstrap() {
  const app = await createApiApp();
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port);
}

void bootstrap();
