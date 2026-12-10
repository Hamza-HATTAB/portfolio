import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { BenchmarkRun } from './fixture.ts';
import { dbUrl, loadRun, redisUrl, requireApi } from './local.ts';

const run = loadRun<BenchmarkRun>('config.json');
const baseline = loadRun<{ runId: string; redis: { stats: string; memory: string } }>('baseline.json');
assert.equal(run.runId, baseline.runId);
assert.equal(run.workspaces.length, 2);
const workspaceIds = run.workspaces.map(({ id }) => id);
assert.ok(workspaceIds.every(id => id.startsWith(`bench-${run.runId}-`)));
process.env.DATABASE_URL = dbUrl;
process.env.NODE_ENV = 'production';

const { prisma, pgPool } = requireApi('./dist/src/lib/prisma.js') as typeof import('../apps/api/dist/src/lib/prisma');
const Redis = (requireApi('ioredis') as typeof import('ioredis')).default;
const redis = new Redis(redisUrl, { maxRetriesPerRequest: 0, commandTimeout: 2500 });

try {
  for (let attempt = 0; attempt < 90; attempt++) {
    const pending = await prisma.outboxEvent.count({
      where: { workspaceId: { in: workspaceIds }, sentAt: null },
    }) + await prisma.scanRun.count({
      where: {
        workspaceId: { in: workspaceIds }, id: { notIn: run.workspaces.map(({ streamId }) => streamId) },
        status: { in: ['QUEUED', 'RUNNING'] },
      },
    });
    if (!pending) break;
    assert.ok(attempt < 89, `${pending} benchmark effects still pending`);
    await delay(1000);
  }

  const [summary] = await prisma.$queryRaw<{
    operations: number; duplicateEffects: number; invalidEffects: number;
    burstRecords: number; workspacesWithWrites: number; queueLagP95Ms: number | null;
  }[]>`
    WITH records AS (
      SELECT "workspaceId", key, response->>'operationId' AS id
      FROM "IdempotencyRecord"
      WHERE "workspaceId" = ANY(${workspaceIds}::text[]) AND operation = 'georadar.scan'
    ), effects AS (
      SELECT s.id, s."workspaceId", s.status, s."startedAt", s."createdAt",
        (SELECT count(*) FROM records r WHERE r.id = s.id AND r."workspaceId" = s."workspaceId") AS admitted,
        (SELECT count(*) FROM "ProviderAttempt" a WHERE a."operationId" = s.id AND a."workspaceId" = s."workspaceId"
          AND a.status = 'SETTLED' AND a."reservedMicroEur" = 1000 AND a."actualMicroEur" = 0) AS settled,
        (SELECT count(*) FROM "ProviderAttempt" a WHERE a."operationId" = s.id AND a."workspaceId" = s."workspaceId") AS attempts,
        (SELECT count(*) FROM "JobStep" j WHERE j."operationId" = s.id AND j."workspaceId" = s."workspaceId") AS steps,
        (SELECT count(*) FROM "JobStep" j WHERE j."operationId" = s.id AND j."workspaceId" = s."workspaceId"
          AND j.state = 'COMPLETED' AND j.attempts = 1) AS completed_steps,
        (SELECT count(*) FROM "OutboxEvent" o WHERE o."aggregateId" = s.id AND o."workspaceId" = s."workspaceId"
          AND o."sentAt" IS NOT NULL AND o.type = 'georadar.scan') AS dispatched,
        (SELECT count(*) FROM "OutboxEvent" o WHERE o."aggregateId" = s.id AND o."workspaceId" = s."workspaceId") AS outboxes,
        (SELECT array_agg(e.type ORDER BY e.seq) FROM "OperationEvent" e
          WHERE e."operationId" = s.id AND e."workspaceId" = s."workspaceId") AS events,
        (SELECT count(*) FROM "EngineMention" m WHERE m."scanRunId" = s.id AND m."workspaceId" = s."workspaceId") AS samples,
        (SELECT count(*) FROM "SiteAudit" a WHERE a."scanRunId" = s.id AND a."workspaceId" = s."workspaceId") AS audits
      FROM "ScanRun" s
      WHERE s."workspaceId" = ANY(${workspaceIds}::text[])
        AND NOT (s.id = ANY(${run.workspaces.map(({ streamId }) => streamId)}::text[]))
    )
    SELECT count(*)::int AS operations,
      count(*) FILTER (WHERE admitted > 1 OR attempts > 1 OR steps > 1 OR outboxes > 1
        OR cardinality(events) > 3 OR samples > 1 OR audits > 1)::int AS "duplicateEffects",
      (count(*) FILTER (WHERE admitted <> 1 OR attempts <> 1 OR settled <> 1 OR steps <> 1 OR completed_steps <> 1
        OR outboxes <> 1 OR dispatched <> 1 OR samples <> 1 OR audits <> 1 OR status <> 'COMPLETE'
        OR events IS DISTINCT FROM ARRAY['queued', 'started', 'completed']::text[])
        + (SELECT count(*) FROM records r WHERE NOT EXISTS
            (SELECT 1 FROM effects e WHERE e.id = r.id AND e."workspaceId" = r."workspaceId"))
        + (SELECT count(*) FROM "SpendBucket" b WHERE b."workspaceId" = ANY(${workspaceIds}::text[])
            AND (b."reservedMicroEur" <> 0 OR b."settledMicroEur" <> 0)))::int AS "invalidEffects",
      (SELECT count(*)::int FROM records WHERE key = ${`${run.runId}-burst`}) AS "burstRecords",
      count(DISTINCT "workspaceId")::int AS "workspacesWithWrites",
      percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM "startedAt" - "createdAt") * 1000)::float8 AS "queueLagP95Ms"
    FROM effects
  `;
  const stat = (info: string, key: string) => Number(new RegExp(`^${key}:(\\d+)`, 'm').exec(info)?.[1]);
  const commands = stat(await redis.info('stats'), 'total_commands_processed');
  const memory = stat(await redis.info('memory'), 'used_memory');
  console.log(JSON.stringify({
    ...summary, redisCommandDelta: commands - stat(baseline.redis.stats, 'total_commands_processed'),
    redisMemoryBytes: memory, redisBaselineMemoryBytes: stat(baseline.redis.memory, 'used_memory'),
    provider: 'local dated replay (no external provider latency or budget)',
  }, null, 2));
  assert.ok(summary.operations > 1 && summary.workspacesWithWrites === 2, 'No workload completed in both workspaces');
  assert.equal(summary.burstRecords, 1, 'The same-key burst must commit one request');
  assert.equal(summary.duplicateEffects, 0);
  assert.equal(summary.invalidEffects, 0);
} finally {
  redis.disconnect();
  await prisma.$disconnect();
  await pgPool.end();
}
