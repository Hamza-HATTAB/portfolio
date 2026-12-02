import { Module } from '@nestjs/common';
import { RayonPulseController } from './rayonpulse.controller';
import { RayonPulseService } from './rayonpulse.service';

@Module({
  controllers: [RayonPulseController],
  providers: [RayonPulseService],
})
export class RayonPulseModule {}
