import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { JobsModule } from '../../jobs/jobs.module';
import { AllergenScanController } from './allergenscan.controller';
import { AllergenScanService } from './allergenscan.service';
import { DeliveryService } from './delivery.service';
import { DishRevisionService } from './dish-revision.service';
import { LabelReviewService } from './label-review.service';
import { MatrixService } from './matrix.service';
import { SupplierService } from './supplier.service';

@Module({
  imports: [AuthModule, JobsModule],
  controllers: [AllergenScanController],
  providers: [
    AllergenScanService,
    SupplierService,
    DeliveryService,
    LabelReviewService,
    DishRevisionService,
    MatrixService,
  ],
  exports: [AllergenScanService],
})
export class AllergenScanModule {}
