import { LABEL_EXTRACTION_JOB, LabelExtractionProcessor } from '../modules/allergenscan/label-extraction.processor';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { DelayedError, UnrecoverableError, Worker } from 'bullmq';
import { GEO_LIVE_SCAN_JOB, GeoScanBusy, LiveGeoScanService } from '../modules/georadar/live-scan.service';
import { SHELF_EXTRACTION_JOB, ShelfExtractionProcessor } from '../modules/rayonpulse/shelf-extraction.processor';
import { SHELF_REVIEW_EVENT, ShelfReviewService } from '../modules/rayonpulse/shelf-review.service';
import { GEO_SCAN_JOB, OperationsService } from './operations.service';
import { OPERATIONS_QUEUE, type OperationJob, OutboxDispatcherService } from './outbox-dispatcher.service';

@Injectable()
export class JobWorkerService implements OnModuleDestroy {
  private readonly logger = new Logger(JobWorkerService.name);
  private worker?: Worker<OperationJob>;

  constructor(
    private readonly operations: OperationsService,
    private readonly live: LiveGeoScanService,
    private readonly shelfExtraction: ShelfExtractionProcessor,
    private readonly shelfReview: ShelfReviewService,
    private readonly labelExtraction: LabelExtractionProcessor,
    private readonly dispatcher: OutboxDispatcherService,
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
  }

  async onModuleDestroy() {
    await this.worker?.close();
  }
}
