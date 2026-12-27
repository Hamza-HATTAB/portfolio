import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

export async function demoStack(t: TestContext, suite: 'DEMO_SEED' | 'DEMO_REPLAY' | 'DEMO_PROVENANCE', worker = false) {
  const database = process.env[`${suite}_TEST_DATABASE_URL`];
  const redis = process.env[`${suite}_TEST_REDIS_URL`];
  assert.ok(database && redis, 'Run through apps/api/scripts/test-e2e.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'portfolio-p1-'));
  Object.assign(process.env, {
    DATABASE_URL: database, REDIS_URL: redis, NODE_ENV: 'test', ALLOW_DEMO_AUTH: 'true',
    DEMO_MODE: 'fixture', AUTH_DEMO_SECRET: 'portfolio-p1-test-signing-secret-only',
    GEMINI_API_KEY: '', EVIDENCE_STORAGE_DIR: directory, EVIDENCE_BLOB_CONTAINER_URL: '',
  });
  const { createApiApp } = await import('../../src/api-app');
  const { prisma, pgPool } = await import('../../src/lib/prisma');
  const { seedDemo } = await import('../../src/demo/demo-seed');
  const { JobWorkerService } = await import('../../src/jobs/job-worker.service');
  const app = await createApiApp();
  t.after(async () => {
    await app.close();
    await prisma.$disconnect();
    await pgPool.end();
    await rm(directory, { recursive: true, force: true });
  });
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  await seedDemo();
  if (worker) app.get(JobWorkerService).start();
  const response = await fetch(origin + '/v1/auth/dev-session', { method: 'POST' });
  assert.equal(response.status, 200, await response.clone().text());
  const cookie = response.headers.get('set-cookie')!.split(';')[0];
  const base = '/v1/workspaces/legacy-demo';
  const api = (path: string, options: RequestInit = {}) => {
    const headers = new Headers(options.headers);
    headers.set('Cookie', cookie);
    if (options.body) headers.set('Content-Type', 'application/json');
    return fetch(origin + base + path, { ...options, headers, signal: AbortSignal.timeout(8000) });
  };
  return { app, prisma, seedDemo, api, origin, cookie };
}

export async function expectJson<T = any>(response: Response, status = 200): Promise<T> {
  assert.equal(response.status, status, await response.clone().text());
  return response.json() as Promise<T>;
}

export async function eventually<T>(read: () => Promise<T>, completed: (value: T) => boolean) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (completed(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Operation did not reach the expected state');
}
