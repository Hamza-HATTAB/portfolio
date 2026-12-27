import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { Prisma, type OutboxEvent } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { RedisService } from '../lib/redis.service';

export const OPERATIONS_QUEUE = 'workspace-operations';

export interface OperationJob {
  workspaceId: string;
  operationId: string;
  inputHash: string;
  input: unknown;
}

export async function workspaceOutboxSummary(workspaceId: string) {
  const where = { workspaceId, sentAt: null };
  const [pendingOutbox, oldest] = await Promise.all([
    prisma.outboxEvent.count({ where }),
    prisma.outboxEvent.findFirst({ where, select: { createdAt: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  return { pendingOutbox, oldestPendingAt: oldest?.createdAt ?? null };
}

@Injectable()
export class OutboxDispatcherService implements OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcherService.name);
  private queue?: Queue<OperationJob>;
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private active = false;

  constructor(private readonly redis: RedisService) {}

  start() {
    if (this.active) return;
    this.active = true;
    this.poll();
  }

  async dispatchOnce() {
    const connection = this.redis.readyClient;
    if (!connection) return 0;

    if (!this.queue) {
      this.queue = new Queue<OperationJob>(OPERATIONS_QUEUE, { connection });
      this.queue.on('error', (error) => this.logger.warn(error.message));
    }
    const queue = this.queue;

    const leaseOwner = randomUUID();
    const events = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<OutboxEvent[]>`
        SELECT * FROM "OutboxEvent"
        WHERE "sentAt" IS NULL AND "availableAt" <= NOW()
          AND ("leaseUntil" IS NULL OR "leaseUntil" < NOW())
        ORDER BY "availableAt" ASC, "id" ASC
        LIMIT 25 FOR UPDATE SKIP LOCKED
      `;
      if (rows.length) {
        await tx.$executeRaw`
          UPDATE "OutboxEvent"
          SET "leaseOwner" = ${leaseOwner}, "leaseUntil" = NOW() + INTERVAL '60 seconds',
              "attempts" = "attempts" + 1
          WHERE "id" IN (${Prisma.join(rows.map(({ id }) => id))})
        `;
      }
      return rows;
    });

    await Promise.allSettled(events.map(async (event) => {
      const where = { id: event.id, leaseOwner, sentAt: null };
      try {
        const { inputHash, input } = event.payload as Pick<OperationJob, 'inputHash' | 'input'>;
        await queue.add(event.type, {
          workspaceId: event.workspaceId, operationId: event.aggregateId, inputHash, input,
        }, {
          jobId: `outbox-${event.id}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: 1000,
          removeOnFail: 1000,
        });
      } catch (error) {
        await prisma.outboxEvent.updateMany({
          where,
          data: {
            leaseOwner: null,
            leaseUntil: null,
            availableAt: new Date(Date.now() + Math.min(60_000, 1000 * 2 ** Math.min(event.attempts, 6))),
            lastError: (error instanceof Error ? error.message : String(error)).slice(0, 1000),
          },
        });
        return;
      }
      await prisma.outboxEvent.updateMany({
        where,
        data: { sentAt: new Date(), leaseOwner: null, leaseUntil: null, lastError: null },
      });
    })).then((results) => {
      for (const result of results) {
        if (result.status === 'rejected') this.logger.warn(`Outbox lease will expire: ${String(result.reason)}`);
      }
    });
    return events.length;
  }

  private poll() {
    this.running = this.dispatchOnce().then(() => undefined).catch((error) => {
      this.logger.warn(`Outbox poll failed: ${(error as Error).message}`);
    }).finally(() => {
      if (this.active) this.timer = setTimeout(() => this.poll(), 1000);
    });
  }

  async onModuleDestroy() {
    this.active = false;
    clearTimeout(this.timer);
    await this.running;
    await this.queue?.close();
  }
}
