import {
  BadRequestException, Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, Patch, Post, Put, Req, Res, Sse, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { AuthGuard } from '../../auth/auth.guard';
import { Roles, Scopes, type AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { RolesGuard } from '../../auth/roles.guard';
import { WorkspaceGuard } from '../../auth/workspace.guard';
import { requireIdempotencyKey } from '../../jobs/idempotency.service';
import { isTerminalOperation, OperationEventsService, parseOperationCursor } from '../../jobs/operation-events.service';
import {
  brandInputSchema, brandUpdateSchema, competitorsSchema, promptSetInputSchema, revisionInputSchema, scanInputSchema,
} from './georadar.schemas';
import { GeoRadarService } from './georadar.service';
import { LiveGeoScanService } from './live-scan.service';

@Controller('v1/workspaces/:wid/geo')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
@Scopes('geo:read')
export class GeoRadarController {
  constructor(
    private readonly geo: GeoRadarService,
    private readonly live: LiveGeoScanService,
    private readonly events: OperationEventsService,
  ) {}

  @Get('brands')
  listBrands(@Param('wid') workspaceId: string) {
    return this.geo.listBrands(workspaceId);
  }

  @Post('brands')
  @Roles('OWNER', 'MANAGER')
  @Scopes('geo:write')
  createBrand(@Param('wid') workspaceId: string, @Body({ schema: brandInputSchema }) input: z.infer<typeof brandInputSchema>) {
    return this.geo.createBrand(workspaceId, input);
  }

  @Get('brands/:id')
  getBrand(@Param('wid') workspaceId: string, @Param('id') id: string) {
    return this.geo.getBrand(workspaceId, id);
  }

  @Patch('brands/:id')
  @Roles('OWNER', 'MANAGER')
  @Scopes('geo:write')
  updateBrand(
    @Param('wid') workspaceId: string, @Param('id') id: string,
    @Body({ schema: brandUpdateSchema }) input: z.infer<typeof brandUpdateSchema>,
  ) {
    return this.geo.updateBrand(workspaceId, id, input);
  }

  @Delete('brands/:id')
  @Roles('OWNER', 'MANAGER')
  @Scopes('geo:write')
  @HttpCode(204)
  archiveBrand(@Param('wid') workspaceId: string, @Param('id') id: string) {
    return this.geo.archiveBrand(workspaceId, id);
  }

  @Put('brands/:id/competitors')
  @Roles('OWNER', 'MANAGER')
  @Scopes('geo:write')
  replaceCompetitors(
    @Param('wid') workspaceId: string, @Param('id') id: string,
    @Body({ schema: competitorsSchema }) input: z.infer<typeof competitorsSchema>,
  ) {
    return this.geo.replaceCompetitors(workspaceId, id, input.competitorBrandIds);
  }

  @Get('brands/:id/prompt-sets')
  listPromptSets(@Param('wid') workspaceId: string, @Param('id') id: string) {
    return this.geo.listPromptSets(workspaceId, id);
  }

  @Post('brands/:id/prompt-sets')
  @Roles('OWNER', 'MANAGER')
  @Scopes('geo:write')
  createPromptSet(
    @Param('wid') workspaceId: string, @Param('id') id: string,
    @Body({ schema: promptSetInputSchema }) input: z.infer<typeof promptSetInputSchema>,
  ) {
    return this.geo.createPromptSet(workspaceId, id, input.name);
  }

  @Post('prompt-sets/:id/revisions')
  @Roles('OWNER', 'MANAGER')
  @Scopes('geo:write')
  createRevision(
    @Req() request: AuthorizedWorkspaceRequest, @Param('wid') workspaceId: string, @Param('id') id: string,
    @Body({ schema: revisionInputSchema }) input: z.infer<typeof revisionInputSchema>,
  ) {
    return this.geo.createRevision(workspaceId, id, request.principal.id, input);
  }

  @Post('brands/:id/scans')
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  @Scopes('geo:write')
  async submit(
    @Req() request: AuthorizedWorkspaceRequest, @Res() response: Response, @Param('wid') workspaceId: string,
    @Param('id') brandId: string, @Headers('idempotency-key') key: string | undefined,
    @Body({ schema: scanInputSchema }) input: z.infer<typeof scanInputSchema>,
  ) {
    const result = await this.live.submit(workspaceId, request.principal.id, requireIdempotencyKey(key), brandId, input.promptRevisionId, input.source);
    response.status(result.statusCode).json(result.response);
  }

  @Get('brands/:id/scans')
  listScans(@Param('wid') workspaceId: string, @Param('id') id: string) {
    return this.geo.listScans(workspaceId, id);
  }

  @Get('scans/:id')
  getScan(@Param('wid') workspaceId: string, @Param('id') id: string) {
    return this.geo.getScan(workspaceId, id);
  }

  @Get('scans/:id/samples')
  listSamples(@Param('wid') workspaceId: string, @Param('id') id: string) {
    return this.geo.listSamples(workspaceId, id);
  }

  @Get('scans/:id/pages/:pageId/patch')
  getPatch(@Param('wid') workspaceId: string, @Param('id') id: string, @Param('pageId') pageId: string) {
    return this.geo.getPatch(workspaceId, id, pageId);
  }

  @Get('scans/:id/report.md')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  report(@Param('wid') workspaceId: string, @Param('id') id: string) {
    return this.geo.report(workspaceId, id);
  }

  @Get('brands/:id/trends')
  trends(@Req() request: AuthorizedWorkspaceRequest, @Param('wid') workspaceId: string, @Param('id') id: string) {
    const revision = request.query.promptRevisionId;
    const source = request.query.source;
    if (source !== undefined && source !== 'LIVE' && source !== 'REPLAY') throw new BadRequestException('Invalid trend source');
    return this.geo.trends(workspaceId, id, typeof revision === 'string' ? revision : undefined, source);
  }

  @Sse('scans/:id/events')
  async stream(
    @Param('wid') workspaceId: string, @Param('id') id: string, @Headers('last-event-id') cursor?: string,
  ) {
    const after = parseOperationCursor(cursor);
    const status = await this.events.status(workspaceId, id);
    return this.events.stream(workspaceId, id, after, isTerminalOperation(status));
  }
}
