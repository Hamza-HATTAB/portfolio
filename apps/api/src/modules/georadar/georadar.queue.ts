import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import type { RedisOptions } from 'ioredis';
import { RedisService } from '../../lib/redis.service';

export interface GeoScanJobPayload {
  scanId: string;
  brandName: string;
  domainUrl: string;
  verticalFr: string;
  promptsFr: string[];
}

@Injectable()
export class GeoRadarQueue implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GeoRadarQueue.name);
  private connection?: RedisOptions;
  private queue?: Queue<GeoScanJobPayload>;
  private worker?: Worker<GeoScanJobPayload>;

  constructor(private readonly redis: RedisService) {}

  onModuleInit() {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) return;
    const parsed = new URL(redisUrl);
    this.connection = {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      db: Number(parsed.pathname.slice(1) || 0),
      tls: parsed.protocol === 'rediss:' ? {} : undefined,
    };
  }

  startWorker(process: (payload: GeoScanJobPayload) => Promise<void>) {
    if (!this.connection || this.worker) return;
    this.worker = new Worker<GeoScanJobPayload>(
      'georadar-scans',
      async (job) => process(job.data),
      {
        connection: { ...this.connection, maxRetriesPerRequest: null },
        concurrency: 1,
        stalledInterval: 300_000,
        drainDelay: 300,
      },
    );
    this.worker.on('error', (error) => this.logger.warn(`GeoRadar worker Redis error: ${error.message}`));
  }

  async enqueueScan(payload: GeoScanJobPayload): Promise<boolean> {
    if (!this.connection || !this.redis.readyClient) return false;
    this.queue ??= new Queue<GeoScanJobPayload>('georadar-scans', {
      connection: { ...this.connection, maxRetriesPerRequest: 1 },
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 50,
        removeOnFail: 50,
      },
    });
    await this.queue.add('georadar.scan', payload, { jobId: `scan-${payload.scanId}` });
    return true;
  }

  async onModuleDestroy() {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
  }
}
