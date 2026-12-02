import { Body, Controller, Get, Header, MessageEvent, Param, Post, Sse, UseGuards } from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { CreateGeoScanInput, CreateGeoScanSchema } from '@portfolio/contracts';
import { RateLimitGuard } from '../../lib/rate-limit.guard';
import { GeoRadarService } from './georadar.service';

@Controller('georadar')
export class GeoRadarController {
  constructor(private readonly geoRadarService: GeoRadarService) {}

  @Get('fixture')
  getFixture() {
    return this.geoRadarService.getFixtureOverview();
  }

  @Get('scans')
  listScans() {
    return this.geoRadarService.listScans();
  }

  @Get('trends')
  getTrends() {
    return this.geoRadarService.getTrends();
  }

  @Get('scans/:id/report')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  exportReport(@Param('id') id: string) {
    return this.geoRadarService.exportMarkdownReport(id);
  }

  @UseGuards(RateLimitGuard)
  @Post('scans')
  createScan(@Body({ schema: CreateGeoScanSchema }) body: CreateGeoScanInput) {
    return this.geoRadarService.createAndRunScan(body);
  }

  @Sse('scans/:id/events')
  streamEvents(@Param('id') id: string): Observable<MessageEvent> {
    return this.geoRadarService.subscribeToScan(id).pipe(
      map((evt) => ({ data: evt })),
    );
  }
}
