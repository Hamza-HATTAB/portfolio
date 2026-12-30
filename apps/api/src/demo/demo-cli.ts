import 'dotenv/config';
import Redis from 'ioredis';
import { DEMO_ISSUER, DEMO_MANAGER_SUBJECT } from '../auth/tokens';
import { WORKER_HEARTBEAT_KEY } from '../jobs/job-worker.service';
import { pgPool, prisma } from '../lib/prisma';
import { demoReplayEnabled } from './demo-config';
import { AssetsService } from '../media/assets.service';
import { fixtureSha256 } from './fixture-registry';
import { demoManifest, demoWorkspace, fixtureFile, fixtureId } from './demo-manifest';
import { seedDemo } from './demo-seed';
import { verifyDemo } from './demo-verify';

async function storedEvidenceAvailable() {
  const assets = new AssetsService();
  for (const entry of demoManifest().assets) {
    const image = await assets.openVerified(fixtureId(entry.key), demoWorkspace);
    const chunks: Buffer[] = [];
    for await (const chunk of image.stream.getStream()) chunks.push(Buffer.from(chunk));
    if (image.sha256 !== entry.sha256 || fixtureSha256(Buffer.concat(chunks)) !== entry.sha256) return false;
  }
  return true;
}

async function doctor() {
  const url = process.env.REDIS_URL;
  const redis = url && new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 0, connectTimeout: 2000, commandTimeout: 2000 });
  if (redis) redis.on('error', () => undefined);
  const heartbeat = async () => {
    if (!redis) return { redis: false, worker: false };
    try {
      await redis.connect();
      return { redis: await redis.ping() === 'PONG', worker: !!await redis.get(WORKER_HEARTBEAT_KEY) };
    } catch {
      return { redis: false, worker: false };
    } finally {
      redis.disconnect();
    }
  };
  const [database, membership, budget, evidence, replay, health] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(() => true, () => false),
    prisma.membership.count({ where: { workspaceId: demoWorkspace, revokedAt: null, role: 'MANAGER',
      user: { issuer: DEMO_ISSUER, subject: DEMO_MANAGER_SUBJECT } } }).catch(() => 0),
    prisma.spendBucket.findUnique({ where: { workspaceId_period_currency: {
      workspaceId: demoWorkspace, currency: 'EUR', period: new Date().toISOString().slice(0, 7),
    } } }).catch(() => null),
    storedEvidenceAvailable().catch(() => false),
    prisma.scanRun.findUnique({ where: { workspaceId: demoWorkspace, id: fixtureId('scan-11'), source: 'REPLAY' } }).catch(() => null),
    heartbeat(),
  ]);
  const report = {
    database, ...health, demoMode: demoReplayEnabled(), demoManager: membership === 1,
    stableSecret: Buffer.byteLength(process.env.AUTH_DEMO_SECRET ?? '') >= 32,
    budget: !!budget && budget.capMicroEur > 0n,
    liveGeoPricing: !!process.env.GEO_GEMINI_PRICE_VERSION && /^[1-9]\d*$/.test(process.env.GEO_GEMINI_RESERVATION_MICRO_EUR ?? ''),
    evidence, replay: !!replay && demoManifest().assets.every(asset => fixtureSha256(fixtureFile(asset.path)) === asset.sha256),
  };
  const { liveGeoPricing, ...required } = report;
  if (!Object.values(required).every(Boolean)) process.exitCode = 1;
  return report;
}

async function main() {
  const command = process.argv[2];
  if (command === 'seed') return seedDemo();
  if (command === 'verify') return verifyDemo(process.env.DEMO_API_URL ?? 'http://127.0.0.1:3001');
  if (command === 'doctor') return doctor();
  throw new Error('Unknown demo command');
}

void main().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
  // Prisma and network errors may contain connection configuration.
  console.error(error?.code ? `Demo command failed (${error.code})` : `Demo command failed (${error?.name ?? 'Error'})`);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
  await pgPool.end();
});
