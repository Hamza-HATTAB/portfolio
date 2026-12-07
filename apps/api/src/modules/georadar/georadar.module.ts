import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { JobsModule } from '../../jobs/jobs.module';
import { GeoRadarController } from './georadar.controller';
import { GeoRadarService } from './georadar.service';
import { LegacyGeoRadarController } from './legacy-georadar.controller';

@Module({
  imports: [AuthModule, JobsModule],
  controllers: [GeoRadarController, LegacyGeoRadarController],
  providers: [GeoRadarService],
})
export class GeoRadarModule {}
