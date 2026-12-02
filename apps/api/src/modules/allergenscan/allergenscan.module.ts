import { Module } from '@nestjs/common';
import { AllergenScanController } from './allergenscan.controller';
import { AllergenScanService } from './allergenscan.service';

@Module({
  controllers: [AllergenScanController],
  providers: [AllergenScanService],
})
export class AllergenScanModule {}
