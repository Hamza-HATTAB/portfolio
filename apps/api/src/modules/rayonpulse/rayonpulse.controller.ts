import { Body, Controller, Get, Header, Param, Post, UseGuards } from '@nestjs/common';
import {
  ShelfAuditConfirmInput,
  ShelfAuditConfirmSchema,
  UpsertCatalogSkuInput,
  UpsertCatalogSkuSchema,
  VisionImageUploadInput,
  VisionImageUploadSchema,
} from '@portfolio/contracts';
import { RateLimitGuard } from '../../lib/rate-limit.guard';
import { RayonPulseService } from './rayonpulse.service';

@Controller('rayonpulse')
export class RayonPulseController {
  constructor(private readonly rayonPulseService: RayonPulseService) {}

  @Get('catalog')
  getCatalog() {
    return this.rayonPulseService.getCatalog();
  }

  @UseGuards(RateLimitGuard)
  @Post('catalog')
  upsertCatalogSku(@Body({ schema: UpsertCatalogSkuSchema }) body: UpsertCatalogSkuInput) {
    return this.rayonPulseService.upsertCatalogSku(body);
  }

  @Get('fixtures')
  getFixtures() {
    return this.rayonPulseService.getFixtures();
  }

  @Get('audits')
  listAudits() {
    return this.rayonPulseService.listAudits();
  }

  @Get('audits/:id/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  exportAudit(@Param('id') id: string) {
    return this.rayonPulseService.exportAuditCsv(id);
  }

  @UseGuards(RateLimitGuard)
  @Post('audits/fixture/:fixtureId')
  runFixture(@Param('fixtureId') fixtureId: 'bay-price-error' | 'bay-clean') {
    return this.rayonPulseService.runFixtureAudit(fixtureId);
  }

  @UseGuards(RateLimitGuard)
  @Post('audits/upload')
  uploadBayPhoto(@Body({ schema: VisionImageUploadSchema }) body: VisionImageUploadInput) {
    return this.rayonPulseService.runUploadedBayAudit(body);
  }

  @UseGuards(RateLimitGuard)
  @Post('audits/:id/confirm')
  confirmAudit(
    @Param('id') id: string,
    @Body({ schema: ShelfAuditConfirmSchema }) body: ShelfAuditConfirmInput,
  ) {
    return this.rayonPulseService.confirmAudit(id, body);
  }
}
