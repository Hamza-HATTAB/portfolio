import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './health.controller';
import { AllergenScanModule } from './modules/allergenscan/allergenscan.module';
import { GeoRadarModule } from './modules/georadar/georadar.module';
import { RayonPulseModule } from './modules/rayonpulse/rayonpulse.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    GeoRadarModule,
    RayonPulseModule,
    AllergenScanModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
