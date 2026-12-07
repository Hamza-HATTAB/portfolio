import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { DelayedError, UnrecoverableError, Worker } from 'bullmq';
import { GEO_SCAN_JOB, OperationsService } from './operations.service';
import { OPERATIONS_QUEUE, type OperationJob, OutboxDispatcherService } from './outbox-dispatcher.service';

@Injectable()
export class JobWorkerService implements OnModuleDestroy {
  private readonly logger = new Logger(JobWorkerService.name);
  private worker?: Worker<OperationJob>;

  constructor(
    private readonly operations: OperationsService,
    private readonly dispatcher: OutboxDispatcherService,
  ) {}

  start() {
    if (this.worker) return;
    const url = process.env.REDIS_URL;
    if (!url) throw new Error('REDIS_URL is required to run job workers');

    this.worker = new Worker<OperationJob>(OPERATIONS_QUEUE, async (job, token) => {
      if (job.name !== GEO_SCAN_JOB) throw new UnrecoverableError(`Unsupported operation job: ${job.name}`);
      try {
        await this.operations.run(job.data);
      } catch (error) {
        const attempt = job.attemptsMade + 1;
        if (attempt >= (job.opts.attempts ?? 1)) {
          try {
            await this.operations.fail(job.data, attempt);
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
