import { BadRequestException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import Redis from 'ioredis';
import { Observable } from 'rxjs';
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { RedisService } from '../lib/redis.service';

const heartbeatMs = 15_000;
const replayPageSize = 100;
const terminalTypes = ['completed', 'partial', 'failed', 'cancelled'];
const channelFor = (operationId: string) => `op:events:${operationId}`;

export function isTerminalOperation(status: string) {
  return ['COMPLETE', 'PARTIAL', 'FAILED', 'CANCELLED'].includes(status);
}

export function parseOperationCursor(lastEventId?: string) {
  const cursor = lastEventId || '0';
  if (!/^\d{1,10}$/.test(cursor) || Number(cursor) > 2_147_483_647) {
    throw new BadRequestException('Invalid Last-Event-ID');
  }
  return Number(cursor);
}

export async function lockOperation(tx: Prisma.TransactionClient, workspaceId: string, operationId: string) {
  const [operation] = await tx.$queryRaw<{ status: string }[]>`
    SELECT "status" FROM "ScanRun"
    WHERE "workspaceId" = ${workspaceId} AND "id" = ${operationId} FOR UPDATE
  `;
  if (!operation) throw new NotFoundException('Operation was not found');
  return operation;
}

export async function lockShelfAudit(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
  const [audit] = await tx.$queryRaw<{ status: string; version: number }[]>`
    SELECT "extractionStatus" AS "status", "version" FROM "ShelfAudit"
    WHERE "workspaceId" = ${workspaceId} AND "id" = ${id} FOR UPDATE
  `;
  if (!audit) throw new NotFoundException('Shelf audit was not found');
  return audit;
}

export async function lockAllergenScan(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
  const [scan] = await tx.$queryRaw<{ status: string }[]>`
    SELECT "extractionStatus" AS "status" FROM "AllergenScan"
    WHERE "workspaceId" = ${workspaceId} AND "id" = ${id} FOR UPDATE
  `;
  if (!scan) throw new NotFoundException('Allergen scan was not found');
  return scan;
}

@Injectable()
export class OperationEventsService implements OnModuleInit, OnModuleDestroy {
  private subscriber?: Redis;
  private readonly watchers = new Map<string, Set<() => void>>();
  private readonly streams = new Map<() => void, ReturnType<typeof setInterval>>();
  private shuttingDown = false;

  constructor(private readonly redis: RedisService) {}

  onModuleInit() {
    if (!process.env.REDIS_URL) return;
    this.subscriber = new Redis(process.env.REDIS_URL, {
      lazyConnect: true,
      enableOfflineQueue: false,
      autoResubscribe: false,
      maxRetriesPerRequest: 0,
      connectTimeout: 1500,
      commandTimeout: 1500,
    });
    this.subscriber.on('error', () => {
      // The heartbeat also checks the database when Redis is unavailable.
    });
    this.subscriber.on('message', (channel) => this.wakeWatchers(channel));
    this.subscriber.on('ready', () => {
      for (const channel of this.watchers.keys()) {
        void this.subscribe(channel).then(() => this.wakeWatchers(channel));
      }
    });
    void this.subscriber.connect().catch(() => undefined);
  }

  streamActivity() {
    return {
      heartbeatTimers: this.streams.size,
      watchers: Array.from(this.watchers.values()).reduce((count, watchers) => count + watchers.size, 0),
    };
  }

  async status(workspaceId: string, operationId: string) {
    const operation = await prisma.scanRun.findUnique({
      where: { id: operationId, workspaceId, operationEvents: { some: {} } },
      select: { status: true },
    });
    if (!operation) throw new NotFoundException('Operation was not found');
    return operation.status;
  }

  async appendEvent(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    operationId: string,
    type: string,
    data: Prisma.InputJsonValue,
    subject: 'scan' | 'shelf' | 'allergen' = 'scan',
  ) {
    const subjects = {
      scan: { id: { scanRunId: operationId }, lock: lockOperation },
      shelf: { id: { shelfAuditId: operationId }, lock: lockShelfAudit },
      allergen: { id: { allergenScanId: operationId }, lock: lockAllergenScan },
    };
    await subjects[subject].lock(tx, workspaceId, operationId);
    const last = await tx.operationEvent.findFirst({
      where: { workspaceId, operationId },
      orderBy: { seq: 'desc' },
      select: { seq: true },
    });
    const event = await tx.operationEvent.create({
      data: { workspaceId, operationId, seq: (last?.seq ?? 0) + 1, type, data, ...subjects[subject].id },
    });
    return {
      event,
      // The caller publishes after commit so readers can already see the event.
      publishAfterCommit: async () => {
        await this.redis.readyClient?.publish(channelFor(operationId), '1').catch(() => undefined);
      },
    };
  }

  stream(workspaceId: string, operationId: string, after: number, terminalAtOpen: boolean) {
    return new Observable<MessageEvent>((observer) => {
      if (this.shuttingDown) {
        observer.complete();
        return;
      }

      const channel = channelFor(operationId);
      const close = () => observer.complete();
      let cursor = after;
      let reading = false;
      let pending = false;
      let watching = false;

      const drain = async () => {
        reading = true;
        try {
          while (pending && !observer.closed) {
            pending = false;
            const events = await prisma.operationEvent.findMany({
              where: { workspaceId, operationId, seq: { gt: cursor } },
              orderBy: { seq: 'asc' },
              take: replayPageSize,
            });
            for (const event of events) {
              if (observer.closed) return;
              cursor = event.seq;
              const payload = event.data && typeof event.data === 'object' && !Array.isArray(event.data)
                ? event.data : { payload: event.data };
              observer.next({ id: String(event.seq), type: event.type, data: JSON.stringify({
                ...payload, createdAt: event.createdAt.toISOString(),
              }) });
              if (terminalTypes.includes(event.type)) {
                close();
                return;
              }
            }

            if (events.length === replayPageSize) {
              pending = true;
              continue;
            }

            const terminal = terminalAtOpen || await prisma.operationEvent.findFirst({
              where: { workspaceId, operationId, seq: { lte: cursor }, type: { in: terminalTypes } },
              select: { seq: true },
            });
            if (terminal) {
              close();
              return;
            }

            if (!watching && !observer.closed) {
              watching = true;
              await this.watch(channel, wake);
              // Read again after subscribing to catch commits during the first replay.
              pending = true;
            }
          }
        } catch (error) {
          observer.error(error);
        } finally {
          reading = false;
        }
      };

      const wake = () => {
        pending = true;
        if (!reading && !observer.closed) void drain();
      };

      const heartbeat = setInterval(() => {
        observer.next({ comment: 'heartbeat' });
        wake();
      }, heartbeatMs);
      this.streams.set(close, heartbeat);
      observer.next({ comment: 'connected' });
      wake();

      return () => {
        clearInterval(heartbeat);
        this.streams.delete(close);
        if (watching) this.unwatch(channel, wake);
      };
    });
  }

  private wakeWatchers(channel: string) {
    for (const wake of this.watchers.get(channel) ?? []) wake();
  }

  private async watch(channel: string, wake: () => void) {
    const existing = this.watchers.get(channel);
    if (existing) {
      existing.add(wake);
    } else {
      this.watchers.set(channel, new Set([wake]));
    }
    // Each caller waits for a subscription acknowledgement before the second read.
    await this.subscribe(channel);
  }

  private async subscribe(channel: string) {
    if (this.subscriber?.status === 'ready') {
      await this.subscriber.subscribe(channel).catch(() => undefined);
    }
  }

  private unwatch(channel: string, wake: () => void) {
    const watchers = this.watchers.get(channel);
    watchers?.delete(wake);
    if (watchers?.size === 0) {
      this.watchers.delete(channel);
      if (this.subscriber?.status === 'ready') {
        void this.subscriber.unsubscribe(channel).catch(() => undefined);
      }
    }
  }

  onModuleDestroy() {
    this.shuttingDown = true;
    for (const close of this.streams.keys()) close();
    this.subscriber?.disconnect();
  }
}
