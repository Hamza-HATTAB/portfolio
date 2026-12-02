import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ShelfAuditConfirmInput,
  ShelfAuditConfirmSchema,
  VisionImageUploadInput,
  VisionImageUploadSchema,
} from '@portfolio/contracts';
import { RayonPulseService } from './rayonpulse.service';

@Controller('rayonpulse')
export class RayonPulseController {
  constructor(private readonly rayonPulseService: RayonPulseService) {}

  @Get('catalog')
  getCatalog() {
    return this.rayonPulseService.getCatalog();
  }

  @Get('fixtures')
  getFixtures() {
    return this.rayonPulseService.getFixtures();
  }

  @Get('audits')
  listAudits() {
    return this.rayonPulseService.listAudits();
  }

  @Post('audits/fixture/:fixtureId')
  runFixture(@Param('fixtureId') fixtureId: 'bay-price-error' | 'bay-clean') {
    return this.rayonPulseService.runFixtureAudit(fixtureId);
  }

  @Post('audits/upload')
  uploadBayPhoto(@Body({ schema: VisionImageUploadSchema }) body: VisionImageUploadInput) {
    return this.rayonPulseService.runUploadedBayAudit(body);
  }

  @Post('audits/:id/confirm')
  confirmAudit(
    @Param('id') id: string,
    @Body({ schema: ShelfAuditConfirmSchema }) body: ShelfAuditConfirmInput,
  ) {
    return this.rayonPulseService.confirmAudit(id, body);
  }
}
