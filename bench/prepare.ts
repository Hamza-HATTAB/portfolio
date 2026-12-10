import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { arch, cpus, totalmem } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { BenchmarkRun } from './fixture.ts';
import { apiDir, dbUrl, redisUrl, requireApi, runDir } from './local.ts';

const issuer = 'urn:portfolio:benchmark';
const audience = 'portfolio-api';
const ttlSeconds = 3600;
const ports = [3311, 3312];

function run(command: string, args: string[], cwd: URL, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} ${args.join(' ')} failed`);
}

function serve() {
  const children = [...ports.map(port => ['main.js', String(port)]), ['worker.js', '']]
    .map(([entry, port]) => spawn(process.execPath, [`dist/src/${entry}`], {
      cwd: apiDir, env: { ...process.env, PORT: port }, stdio: 'inherit',
    }));
  const stop = () => {
    clearTimeout(expiry);
    for (const child of children) child.kill('SIGTERM');
  };
  const expiry = setTimeout(stop, ttlSeconds * 1000);
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  for (const child of children) {
    child.once('exit', stop);
    child.once('error', stop);
  }
}

async function prepare() {
  const endpoints = ports.map(port => `http://127.0.0.1:${port}`);
  for (const endpoint of endpoints) {
    const active = await fetch(endpoint + '/health/live', { signal: AbortSignal.timeout(1000) }).catch(() => null);
    await active?.body?.cancel();
    if (active) throw new Error(`Benchmark port in use: ${endpoint}`);
  }
  run('docker', ['compose', '-p', 'portfolio-test', '-f', 'compose.test.yml', 'up', '-d', '--wait'],
    new URL('../', import.meta.url));
  run('pnpm', ['prisma:migrate'], apiDir, { ...process.env, DIRECT_URL: dbUrl });
  run('pnpm', ['build:contracts'], new URL('../', import.meta.url));
  run('pnpm', ['prisma:generate'], apiDir);
  run('pnpm', ['build'], apiDir);

  process.env.DATABASE_URL = dbUrl;
  process.env.NODE_ENV = 'production';
  const { prisma, pgPool } = requireApi('./dist/src/lib/prisma.js') as typeof import('../apps/api/dist/src/lib/prisma');
  const Redis = (requireApi('ioredis') as typeof import('ioredis')).default;
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 0, commandTimeout: 2500 });
  const secret = randomBytes(32).toString('hex');
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const runId = randomUUID();
  const workspaces: BenchmarkRun['workspaces'] = [];
  try {
    for (const side of ['a', 'b']) {
      const subject = `${runId}-${side}`;
      const workspaceId = `bench-${subject}`;
      const user = await prisma.user.create({ data: { issuer, subject, displayName: 'Benchmark operator' } });
      await prisma.workspace.create({ data: {
        id: workspaceId, name: `Benchmark ${side.toUpperCase()}`,
        memberships: { create: { userId: user.id, role: 'OWNER' } },
        spendBuckets: { create: [new Date(), new Date(Date.now() + ttlSeconds * 1000)]
          .map(date => date.toISOString().slice(0, 7))
          .filter((period, index, values) => values.indexOf(period) === index)
          .map(period => ({ period, currency: 'EUR', capMicroEur: 100_000_000n })),
        },
      } });
      const brand = await prisma.brand.create({ data: {
        workspaceId, name: 'SSE fixture', domainUrl: 'https://sse-fixture.invalid', homeUrl: 'https://sse-fixture.invalid',
        verticalFr: 'Fixture', canonicalHost: 'sse-fixture.invalid',
      } });
      // This open stream has no outbox entry. Benchmark enqueues use the real outbox.
      const stream = await prisma.scanRun.create({ data: { workspaceId, brandId: brand.id, source: 'REPLAY' } });
      await prisma.operationEvent.create({ data: {
        workspaceId, operationId: stream.id, scanRunId: stream.id, seq: 1, type: 'queued', data: { status: 'QUEUED' },
      } });
      const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
      const claims = Buffer.from(JSON.stringify({ iss: issuer, aud: audience, sub: subject, exp: expiresAt })).toString('base64url');
      const signed = `${header}.${claims}`;
      const token = `${signed}.${createHmac('sha256', secret).update(signed).digest('base64url')}`;
      workspaces.push({ id: workspaceId, streamId: stream.id, token });
    }
    mkdirSync(runDir, { recursive: true, mode: 0o700 });
    writeFileSync(new URL('baseline.json', runDir), JSON.stringify({
      runId, cpu: cpus()[0]?.model, logicalCpus: cpus().length, arch: arch(), memoryBytes: totalmem(),
      apiReplicas: ports.length, workerReplicas: 1, pgPoolPerProcess: 5, provider: 'local dated replay',
      redis: { stats: await redis.info('stats'), memory: await redis.info('memory') },
    }, null, 2));
  } finally {
    redis.disconnect();
    await prisma.$disconnect();
    await pgPool.end();
  }
  const log = openSync(new URL('services.log', runDir), 'a', 0o600);
  const services = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve'], {
    cwd: apiDir, detached: true, stdio: ['ignore', log, log],
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production', HOST: '127.0.0.1', DATABASE_URL: dbUrl, REDIS_URL: redisUrl,
      DEMO_MODE: 'fixture', ALLOW_DEMO_AUTH: 'false', RUN_EMBEDDED_WORKER: 'false',
      AUTH_JWT_ISSUER: issuer, AUTH_JWT_AUDIENCE: audience, AUTH_JWT_SECRET: secret,
      GOOGLE_API_KEY: '', GEMINI_API_KEY: '', EVIDENCE_BLOB_CONTAINER_URL: '',
      EVIDENCE_STORAGE_DIR: fileURLToPath(new URL('evidence/', runDir)),
    },
  });
  closeSync(log);
  try {
    for (let attempt = 0; attempt < 40; attempt++) {
      const ready = await Promise.all(endpoints.map(async endpoint => {
        const response = await fetch(endpoint + '/health/ready', { signal: AbortSignal.timeout(1500) }).catch(() => null);
        await response?.body?.cancel();
        return response?.ok;
      }));
      if (ready.every(Boolean)) {
        const config: BenchmarkRun = { runId, expiresAt, endpoints, workspaces };
        writeFileSync(new URL('config.json', runDir), JSON.stringify(config), { mode: 0o600 });
        services.unref();
        console.log('Benchmark ready. Run k6 run bench/portfolio.ts from the repository root.');
        return;
      }
      await delay(250);
    }
    throw new Error('Benchmark API did not become ready. Inspect bench/.run/services.log');
  } catch (error) {
    services.kill('SIGTERM');
    throw error;
  }
}

if (process.argv.includes('--serve')) serve();
else await prepare();
