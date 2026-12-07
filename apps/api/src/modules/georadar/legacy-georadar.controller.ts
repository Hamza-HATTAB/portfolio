import { Controller, Get, GoneException, NotFoundException, Post } from '@nestjs/common';
import { extractVisiblePageFacts } from '@portfolio/contracts';
import { ALLOWLISTED_BRAND, BUNDLED_PAGE_HTML, BUNDLED_ROBOTS_TXT, FIXED_PROMPTS_FR } from './demo/replay-fixture';

@Controller('georadar')
export class LegacyGeoRadarController {
  @Get('fixture')
  fixture() {
    return {
      allowlistedBrand: ALLOWLISTED_BRAND,
      fixedPromptsFr: FIXED_PROMPTS_FR,
      visiblePageFacts: extractVisiblePageFacts(BUNDLED_PAGE_HTML, ALLOWLISTED_BRAND.domainUrl, BUNDLED_ROBOTS_TXT),
    };
  }

  @Get(['scans', 'trends'])
  history() {
    return [];
  }

  @Get(['scans/:id/report', 'scans/:id/events'])
  scan() {
    throw new NotFoundException('Scan was not found');
  }

  @Post('scans')
  create() {
    throw new GoneException('Create scans through the authenticated workspace GeoRadar API');
  }
}
