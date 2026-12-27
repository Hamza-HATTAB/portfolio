import { GeoReplayService } from '../demo/geo-replay.service';
import { LabelExtractionProcessor } from '../modules/allergenscan/label-extraction.processor';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GeoCrawlerService } from '../modules/georadar/crawler.service';
import { GroundedProvider } from '../modules/georadar/grounded-provider';
import { LiveGeoScanService } from '../modules/georadar/live-scan.service';
import { MediaModule } from '../media/media.module';
import { AssortmentService } from '../modules/rayonpulse/assortment.service';
import { ShelfExtractionProcessor } from '../modules/rayonpulse/shelf-extraction.processor';
import { ShelfReviewService } from '../modules/rayonpulse/shelf-review.service';
import { BudgetService } from './budget.service';
import { EventsController } from './events.controller';
import { IdempotencyService } from './idempotency.service';
import { JobWorkerService } from './job-worker.service';
import { OperationEventsService } from './operation-events.service';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';
import { OutboxDispatcherService } from './outbox-dispatcher.service';

@Module({
  imports: [AuthModule, MediaModule],
  controllers: [EventsController, OperationsController],
  providers: [
    BudgetService, IdempotencyService, JobWorkerService, OperationEventsService,
    OperationsService, OutboxDispatcherService, GeoReplayService, GeoCrawlerService, GroundedProvider, LiveGeoScanService,
    AssortmentService, ShelfExtractionProcessor, ShelfReviewService, LabelExtractionProcessor,
  ],
  exports: [
    JobWorkerService, LiveGeoScanService, OperationEventsService, AssortmentService, ShelfExtractionProcessor, ShelfReviewService, LabelExtractionProcessor,
  ],
})
export class JobsModule {}
