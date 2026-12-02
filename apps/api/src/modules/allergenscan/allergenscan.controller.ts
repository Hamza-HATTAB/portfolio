import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  AllergenConfirmInput,
  AllergenConfirmSchema,
  VisionImageUploadInput,
  VisionImageUploadSchema,
} from '@portfolio/contracts';
import { AllergenScanService, SYNTHETIC_LABEL_FIXTURES } from './allergenscan.service';

@Controller('allergenscan')
export class AllergenScanController {
  constructor(private readonly allergenScanService: AllergenScanService) {}

  @Get('fixtures')
  getFixtures() {
    return this.allergenScanService.getFixtures();
  }

  @Get('scans')
  listScans() {
    return this.allergenScanService.listScans();
  }

  @Post('scans/fixture/:fixtureId')
  runFixture(@Param('fixtureId') fixtureId: keyof typeof SYNTHETIC_LABEL_FIXTURES) {
    return this.allergenScanService.runFixtureScan(fixtureId);
  }

  @Post('scans/upload')
  uploadLabelPhoto(@Body({ schema: VisionImageUploadSchema }) body: VisionImageUploadInput) {
    return this.allergenScanService.runUploadedLabelScan(body);
  }

  @Post('scans/:id/confirm')
  confirmScan(
    @Param('id') id: string,
    @Body({ schema: AllergenConfirmSchema }) body: AllergenConfirmInput,
  ) {
    return this.allergenScanService.confirmScan(id, body);
  }
}
