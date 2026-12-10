import { LABEL_EXTRACTION_JOB, LabelExtractionProcessor } from '../modules/allergenscan/label-extraction.processor';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { DelayedError, UnrecoverableError, Worker } from 'bullmq';
import { GEO_LIVE_SCAN_JOB, GeoScanBusy, LiveGeoScanService } from '../modules/georadar/live-scan.service';
import { SHELF_EXTRACTION_JOB, ShelfExtractionProcessor } from '../modules/rayonpulse/shelf-extraction.processor';
import { SHELF_REVIEW_EVENT, ShelfReviewService } from '../modules/rayonpulse/shelf-review.service';
import { prisma } from '../lib/prisma';
import { RedisService } from '../lib/redis.service';
import { GEO_SCAN_JOB, OperationsService } from './operations.service';
import { OPERATIONS_QUEUE, type OperationJob, OutboxDispatcherService } from './outbox-dispatcher.service';

@Injectable()
export class JobWorkerService implements OnModuleDestroy {
  private readonly logger = new Logger(JobWorkerService.name);
  private heartbeat?: ReturnType<typeof setInterval>;
  private worker?: Worker<OperationJob>;

  constructor(
    private readonly operations: OperationsService,
    private readonly live: LiveGeoScanService,
    private readonly shelfExtraction: ShelfExtractionProcessor,
    private readonly shelfReview: ShelfReviewService,
    private readonly labelExtraction: LabelExtractionProcessor,
    private readonly dispatcher: OutboxDispatcherService,
    private readonly redis: RedisService,
  ) {}

  start() {
    if (this.worker) return;
    const url = process.env.REDIS_URL;
    if (!url) throw new Error('REDIS_URL is required to run job workers');

    const handlers = new Map<string, { run(job: OperationJob): Promise<unknown>; fail(job: OperationJob, attempt: number): Promise<unknown> }>([
      [GEO_LIVE_SCAN_JOB, this.live],
      [GEO_SCAN_JOB, this.operations],
      [SHELF_EXTRACTION_JOB, this.shelfExtraction],
      [SHELF_REVIEW_EVENT, this.shelfReview],
      [LABEL_EXTRACTION_JOB, this.labelExtraction],
    ]);
    this.worker = new Worker<OperationJob>(OPERATIONS_QUEUE, async (job, token) => {
      const handler = handlers.get(job.name);
      if (process.env.PORTFOLIO_TELEMETRY === 'true') {
        console.log(JSON.stringify({
          event: 'job_started', workspaceId: job.data.workspaceId, operationId: job.data.operationId,
          operation: job.name, queueLagMs: Date.now() - job.timestamp,
        }));
      }
      if (!handler) throw new UnrecoverableError(`Unsupported operation job: ${job.name}`);
      try {
        await handler.run(job.data);
      } catch (error) {
        if (error instanceof GeoScanBusy) {
          await job.moveToDelayed(error.retryAt, token);
          throw new DelayedError();
        }
        const attempt = job.attemptsMade + 1;
        if (attempt >= (job.opts.attempts ?? 1)) {
          try {
            await handler.fail(job.data, attempt);
          } catch (persistError) {
            this.logger.error(`Could not record failure for job ${job.id}`, (persistError as Error).stack);
            await job.moveToDelayed(Date.now() + 30_000, token);
            throw new DelayedError();
          }
        }
        throw error;
      }
    }, { connection: { url, maxRetriesPerRequest: null } });
    this.worker.on('error', (error) => this.logger.error(error.message));
    this.worker.on('failed', (job, error) => this.logger.warn(`Job ${job?.id} failed: ${error.message}`));
    this.dispatcher.start();
    if (process.env.PORTFOLIO_TELEMETRY === 'true') {
      this.heartbeat = setInterval(() => void this.reportHeartbeat(), 30_000);
      this.heartbeat.unref();
      void this.reportHeartbeat();
    }
  }

  private async reportHeartbeat() {
    const connection = this.redis.readyClient;
    if (!this.worker?.isRunning() || !connection) return;
    try {
      const [oldest, queue] = await Promise.all([
        prisma.outboxEvent.findFirst({ where: { sentAt: null }, orderBy: { availableAt: 'asc' }, select: { createdAt: true } }),
        this.worker.client.then(client => client.status),
      ]);
      if (queue !== 'ready') return;
      console.log(JSON.stringify({
        event: 'worker_heartbeat',
        oldestUnsentMs: oldest ? Date.now() - oldest.createdAt.getTime() : 0,
      }));
    } catch {
      this.logger.warn('Worker heartbeat dependency check failed');
    }
  }

  async onModuleDestroy() {
    clearInterval(this.heartbeat);
    await this.worker?.close();
  }
}
