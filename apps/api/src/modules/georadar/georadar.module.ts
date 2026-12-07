import { Module } from '@nestjs/common';
import { GeoRadarController } from './georadar.controller';
import { GeoRadarQueue } from './georadar.queue';
import { GeoRadarService } from './georadar.service';

@Module({
  controllers: [GeoRadarController],
  providers: [GeoRadarQueue, GeoRadarService],
  exports: [GeoRadarService],
})
export class GeoRadarModule {}
