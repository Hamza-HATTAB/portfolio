import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';

export interface GeoScanJobPayload {
  scanId: string;
  brandName: string;
  domainUrl: string;
  verticalFr: string;
  promptsFr: string[];
}

export type GeoScanProcessor = (payload: GeoScanJobPayload) => Promise<void>;

/**
 * Bounded on-demand BullMQ queue tuned for Upstash Free (500k cmd/mo cap):
 * 300s stalledInterval/guardInterval/drainDelay prevents idle polling burn.
 */
@Injectable()
export class GeoRadarQueue implements OnModuleInit, OnModuleDestroy {
  private queue: Queue<GeoScanJobPayload> | null = null;
  private worker: Worker<GeoScanJobPayload> | null = null;
  private processor: GeoScanProcessor | null = null;

  registerProcessor(fn: GeoScanProcessor) {
    this.processor = fn;
  }

  async onModuleInit() {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) return;

    try {
      const parsed = new URL(redisUrl);
      const connection = {
        host: parsed.hostname,
        port: Number(parsed.port || 6379),
        password: parsed.password || undefined,
        tls: parsed.protocol === 'rediss:' ? {} : undefined,
        maxRetriesPerRequest: null,
      };

      this.queue = new Queue<GeoScanJobPayload>('georadar-scans', {
        connection,
        defaultJobOptions: {
          attempts: 2,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: 50,
          removeOnFail: 50,
        },
      });

      this.worker = new Worker<GeoScanJobPayload>(
        'georadar-scans',
        async (job: Job<GeoScanJobPayload>) => {
          if (this.processor) {
            await this.processor(job.data);
          }
        },
        {
          connection,
          concurrency: 1,
          stalledInterval: 300_000,
          drainDelay: 300,
        },
      );
    } catch {
      this.queue = null;
      this.worker = null;
    }
  }

  async enqueueScan(payload: GeoScanJobPayload): Promise<boolean> {
    if (!this.queue) return false;
    await this.queue.add('georadar.scan', payload, {
      jobId: `scan-${payload.scanId}`,
    });
    return true;
  }

  async onModuleDestroy() {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
  }
}
