import { Controller, Get, GoneException, NotFoundException, Post } from '@nestjs/common';

@Controller('rayonpulse')
export class LegacyRayonPulseController {
  @Get(['audits', 'catalog', 'fixtures'])
  legacyLists() {
    return [];
  }

  @Get('audits/:id/export')
  exportAudit() {
    throw new NotFoundException('Audit was not found');
  }

  @Post(['catalog', 'audits/fixture/:fixtureId', 'audits/upload', 'audits/:id/confirm'])
  legacyWrite() {
    throw new GoneException('Use the authenticated workspace Rayon API');
  }
}
