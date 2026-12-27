import { BadRequestException, Injectable } from '@nestjs/common';
import { WORKER_HEARTBEAT_KEY } from '../../jobs/job-worker.service';
import { workspaceOutboxSummary } from '../../jobs/outbox-dispatcher.service';
import { prisma } from '../../lib/prisma';
import { RedisService } from '../../lib/redis.service';

@Injectable()
export class OverviewService {
  constructor(private readonly redis: RedisService) {}

  async telemetry(workspaceId: string) {
    const [workerHeartbeat, outbox, evidenceFiles, auditEvents, spendBucket, recentOperations] = await Promise.all([
      this.redis.readyClient?.get(WORKER_HEARTBEAT_KEY).catch(() => null),
      workspaceOutboxSummary(workspaceId),
      prisma.evidenceAsset.count({ where: { workspaceId, status: 'READY' } }),
      prisma.auditEvent.count({ where: { workspaceId } }),
      prisma.spendBucket.findFirst({
        where: { workspaceId }, orderBy: { period: 'desc' },
        select: { period: true, settledMicroEur: true, reservedMicroEur: true },
      }),
      prisma.operationEvent.findMany({
        where: { workspaceId }, orderBy: [{ createdAt: 'desc' }, { operationId: 'desc' }, { seq: 'desc' }], take: 10,
        select: { operationId: true, type: true, seq: true, createdAt: true,
          operation: { select: { source: true } },
          shelfAudit: { select: { source: true } },
          allergenScan: { select: { source: true } },
        },
      }),
    ]);
    return {
      checkedAt: new Date().toISOString(),
      workerHeartbeat: workerHeartbeat ?? null, ...outbox, evidenceFiles, auditEvents,
      spendBucket: spendBucket && {
        period: spendBucket.period,
        settledMicroEur: spendBucket.settledMicroEur.toString(),
        reservedMicroEur: spendBucket.reservedMicroEur.toString(),
      },
      recentOperations: recentOperations.map(({ operation, shelfAudit, allergenScan, ...event }) => ({
        ...event, product: operation ? 'geo' : shelfAudit ? 'rayon' : 'allergen',
        source: operation?.source ?? shelfAudit?.source ?? allergenScan?.source ?? 'LEGACY_UNKNOWN',
      })),
    };
  }

  async activity(workspaceId: string, cursor?: string) {
    if (cursor && (cursor.length > 128 || !await prisma.auditEvent.findUnique({
      where: { id: cursor, workspaceId }, select: { id: true },
    }))) throw new BadRequestException('Invalid activity cursor');
    const rows = await prisma.auditEvent.findMany({
      where: { workspaceId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: 26,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: { id: true, actorType: true, action: true, entityType: true, entityId: true, entityVersion: true, occurredAt: true },
    });
    const items = rows.slice(0, 25);
    return { items, nextCursor: rows.length > items.length ? items.at(-1)?.id : null };
  }

  async spend(workspaceId: string) {
    const buckets = await prisma.spendBucket.findMany({ where: { workspaceId }, orderBy: { period: 'desc' }, take: 12 });
    const uncertain = await prisma.providerAttempt.groupBy({
      by: ['spendBucketId'], where: { workspaceId, status: 'UNKNOWN', spendBucketId: { in: buckets.map(bucket => bucket.id) } },
      _count: { _all: true }, _sum: { reservedMicroEur: true },
    });
    return { product: 'geo', buckets: buckets.map(bucket => {
      const unknown = uncertain.find(row => row.spendBucketId === bucket.id);
      return {
        period: bucket.period, currency: bucket.currency, capMicroEur: bucket.capMicroEur.toString(),
        reservedMicroEur: bucket.reservedMicroEur.toString(), settledMicroEur: bucket.settledMicroEur.toString(),
        unknownAttempts: unknown?._count._all ?? 0,
        unknownReservedMicroEur: (unknown?._sum.reservedMicroEur ?? 0n).toString(),
      };
    }) };
  }
}
