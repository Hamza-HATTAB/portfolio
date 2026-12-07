import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { JobsModule } from '../../jobs/jobs.module';
import { CatalogService } from './catalog.service';
import { LegacyRayonPulseController } from './legacy-rayonpulse.controller';
import { PromotionService } from './promo-rules';
import { RayonPulseController } from './rayonpulse.controller';

@Module({
  imports: [AuthModule, JobsModule],
  controllers: [RayonPulseController, LegacyRayonPulseController],
  providers: [CatalogService, PromotionService],
})
export class RayonPulseModule {}
