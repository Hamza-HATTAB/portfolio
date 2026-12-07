import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { GeoRadarController } from './georadar.controller';
import { GeoRadarQueue } from './georadar.queue';
import { GeoRadarService } from './georadar.service';

@Module({
  controllers: [GeoRadarController],
  providers: [GeoRadarQueue, GeoRadarService],
})
export class GeoRadarModule implements OnApplicationBootstrap {
  constructor(private readonly service: GeoRadarService) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV !== 'production') this.service.startWorker();
  }
}
