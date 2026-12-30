import { AuthService } from '../auth/auth.service';
import { prisma } from '../lib/prisma';
import { AssetsService } from '../media/assets.service';
import { hostedDemoSeedEnabled } from './demo-config';
import { demoWorkspace, fixtureId } from './demo-manifest';
import { seedFixtureAssets } from './fixture-assets';
import { requireLocalReplay } from './fixture-registry';
import { seedAllergenScan } from './seed-allergenscan';
import { seedGeoRadar } from './seed-georadar';
import { seedRayonPulse } from './seed-rayonpulse';

export async function seedDemo() {
  requireLocalReplay(demoWorkspace);
  const database = new URL(process.env.DATABASE_URL ?? '');
  if (!hostedDemoSeedEnabled() && !['localhost', '127.0.0.1', '[::1]', 'postgres'].includes(database.hostname)) {
    throw new Error('Demo seed requires a local PostgreSQL database or ALLOW_HOSTED_DEMO_SEED=true');
  }
  return prisma.$transaction(async tx => {
    const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>`
      SELECT pg_try_advisory_xact_lock(234913, 1) AS acquired
    `;
    if (!lock.acquired) throw new Error('Another demo installation is in progress');

    const auth = new AuthService();
    const { userId } = await auth.provisionDemoIdentity(fixtureId('seed'), true);
    await auth.provisionDemoIdentity(fixtureId('seed'), false);
    await seedFixtureAssets(new AssetsService(), userId);
    const brandId = await seedGeoRadar(tx, userId);
    await seedRayonPulse(tx, userId);
    await seedAllergenScan(tx, userId);
    for (const period of new Set(['2026-11', '2026-12', new Date().toISOString().slice(0, 7)])) {
      const key = { workspaceId: demoWorkspace, period, currency: 'EUR' };
      await tx.spendBucket.upsert({
        where: { workspaceId_period_currency: key }, update: {},
        create: { ...key, id: fixtureId(`budget-${period}`), capMicroEur: 10_000_000n },
      });
    }
    return { workspaceId: demoWorkspace, brandId, version: 'v1' };
  }, { timeout: 300_000, maxWait: 30_000 });
}
