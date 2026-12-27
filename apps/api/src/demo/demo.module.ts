import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { JobsModule } from '../jobs/jobs.module';
import { DemoScenariosController } from './demo-scenarios.controller';
import { DemoScenariosService } from './demo-scenarios.service';

@Module({
  imports: [AuthModule, JobsModule],
  controllers: [DemoScenariosController],
  providers: [DemoScenariosService],
})
export class DemoModule {}
