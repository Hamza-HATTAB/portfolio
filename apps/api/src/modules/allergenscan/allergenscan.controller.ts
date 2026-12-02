import { Body, Controller, Get, Header, Param, Post, UseGuards } from '@nestjs/common';
import {
  AllergenConfirmInput,
  AllergenConfirmSchema,
  CreateMenuDishInput,
  CreateMenuDishSchema,
  VisionImageUploadInput,
  VisionImageUploadSchema,
} from '@portfolio/contracts';
import { RateLimitGuard } from '../../lib/rate-limit.guard';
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

  @Get('dishes')
  listDishes() {
    return this.allergenScanService.listDishes();
  }

  @UseGuards(RateLimitGuard)
  @Post('dishes')
  createDish(@Body({ schema: CreateMenuDishSchema }) body: CreateMenuDishInput) {
    return this.allergenScanService.createMenuDish(body);
  }

  @Get('menu-matrix/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  exportMatrix() {
    return this.allergenScanService.exportMenuMatrixCsv();
  }

  @UseGuards(RateLimitGuard)
  @Post('scans/fixture/:fixtureId')
  runFixture(@Param('fixtureId') fixtureId: keyof typeof SYNTHETIC_LABEL_FIXTURES) {
    return this.allergenScanService.runFixtureScan(fixtureId);
  }

  @UseGuards(RateLimitGuard)
  @Post('scans/upload')
  uploadLabelPhoto(@Body({ schema: VisionImageUploadSchema }) body: VisionImageUploadInput) {
    return this.allergenScanService.runUploadedLabelScan(body);
  }

  @UseGuards(RateLimitGuard)
  @Post('scans/:id/confirm')
  confirmScan(
    @Param('id') id: string,
    @Body({ schema: AllergenConfirmSchema }) body: AllergenConfirmInput,
  ) {
    return this.allergenScanService.confirmScan(id, body);
  }
}
