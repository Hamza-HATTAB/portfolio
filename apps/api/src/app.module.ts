import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
import { JobsModule } from './jobs/jobs.module';
import { DemoModule } from './demo/demo.module';
import { OverviewModule } from './modules/overview/overview.module';
import { ProblemFilter } from './lib/problem-filter';
import { InfrastructureModule } from './lib/infrastructure.module';
import { MediaModule } from './media/media.module';
import { HealthController } from './health.controller';
import { AllergenScanModule } from './modules/allergenscan/allergenscan.module';
import { GeoRadarModule } from './modules/georadar/georadar.module';
import { RayonPulseModule } from './modules/rayonpulse/rayonpulse.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    InfrastructureModule,
    AuthModule,
    JobsModule,
    DemoModule,
    OverviewModule,
    MediaModule,
    GeoRadarModule,
    RayonPulseModule,
    AllergenScanModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: ProblemFilter }],
})
export class AppModule {}
