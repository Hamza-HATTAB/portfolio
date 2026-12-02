import { Module } from '@nestjs/common';
import { GeoRadarController } from './georadar.controller';
import { GeoRadarService } from './georadar.service';

@Module({
  controllers: [GeoRadarController],
  providers: [GeoRadarService],
})
export class GeoRadarModule {}
