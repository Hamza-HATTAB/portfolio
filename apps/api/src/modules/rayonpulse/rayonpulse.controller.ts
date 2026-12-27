import { Body, Controller, Get, Headers, Param, Patch, Post, Put, Query, Req, Res, Sse, UseGuards } from '@nestjs/common';
import { prisma } from '../../lib/prisma';
import type { Response } from 'express';
import type { z } from 'zod';
import { AuthGuard } from '../../auth/auth.guard';
import { Roles, Scopes, type AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { RolesGuard } from '../../auth/roles.guard';
import { WorkspaceGuard } from '../../auth/workspace.guard';
import { requireIdempotencyKey } from '../../jobs/idempotency.service';
import { isTerminalOperation, OperationEventsService, parseOperationCursor } from '../../jobs/operation-events.service';
import { AssortmentService } from './assortment.service';
import { CatalogService } from './catalog.service';
import { PromotionService } from './promo-rules';
import {
  assortmentSchema, baySchema, captureSchema, exportSchema, priceSchema, promotionSchema, reviewSchema,
  skuSchema, storeSchema, taskPatchSchema,
} from './rayonpulse.schemas';
import { ShelfExtractionProcessor } from './shelf-extraction.processor';
import { requireVersion } from '../../lib/if-match';
import { ShelfReviewService } from './shelf-review.service';
import { exportRows, listTasks, taskCsv } from './task-export';

@Controller('v1/workspaces/:wid/rayon')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
@Scopes('rayon:read')
export class RayonPulseController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly assortment: AssortmentService,
    private readonly promotions: PromotionService,
    private readonly extraction: ShelfExtractionProcessor,
    private readonly reviews: ShelfReviewService,
    private readonly events: OperationEventsService,
  ) {}

  @Get('stores')
  listStores(@Param('wid') wid: string) {
    return this.catalog.listStores(wid);
  }

  @Post('stores')
  @Roles('OWNER', 'MANAGER')
  @Scopes('rayon:write')
  createStore(@Param('wid') wid: string, @Body({ schema: storeSchema }) body: z.infer<typeof storeSchema>) {
    return this.catalog.createStore(wid, body);
  }

  @Get('stores/:id/bays')
  listBays(@Param('wid') wid: string, @Param('id') id: string) {
    return this.catalog.listBays(wid, id);
  }

  @Post('stores/:id/bays')
  @Roles('OWNER', 'MANAGER')
  @Scopes('rayon:write')
  createBay(@Param('wid') wid: string, @Param('id') id: string, @Body({ schema: baySchema }) body: z.infer<typeof baySchema>) {
    return this.catalog.createBay(wid, id, body);
  }

  @Get('skus')
  listSkus(@Param('wid') wid: string) {
    return this.catalog.listSkus(wid);
  }

  @Post('skus')
  @Roles('OWNER', 'MANAGER')
  @Scopes('rayon:write')
  createSku(@Param('wid') wid: string, @Body({ schema: skuSchema }) body: z.infer<typeof skuSchema>) {
    return this.catalog.createSku(wid, body);
  }

  @Get('stores/:id/promotions')
  listPromotions(@Param('wid') wid: string, @Param('id') id: string) {
    return this.promotions.list(wid, id);
  }

  @Post('stores/:id/promotions')
  @Roles('OWNER', 'MANAGER')
  @Scopes('rayon:write')
  createPromotion(@Param('wid') wid: string, @Param('id') id: string, @Body({ schema: promotionSchema }) body: z.infer<typeof promotionSchema>) {
    return this.promotions.create(wid, id, body);
  }

  @Put('bays/:id/assortment')
  @Roles('OWNER', 'MANAGER')
  @Scopes('rayon:write')
  putAssortment(@Param('wid') wid: string, @Param('id') id: string, @Body({ schema: assortmentSchema }) body: z.infer<typeof assortmentSchema>) {
    return this.assortment.updateAssortment(wid, id, body);
  }

  @Post('stores/:id/prices')
  @Roles('OWNER', 'MANAGER')
  @Scopes('rayon:write')
  postPrice(@Param('wid') wid: string, @Param('id') id: string, @Body({ schema: priceSchema }) body: z.infer<typeof priceSchema>) {
    return this.assortment.addPrice(wid, id, body);
  }

  @Post('bays/:id/audits')
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  @Scopes('rayon:write')
  async submitAudit(
    @Req() request: AuthorizedWorkspaceRequest, @Res() response: Response, @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body({ schema: captureSchema }) body: z.infer<typeof captureSchema>,
  ) {
    const result = await this.extraction.submit(request.workspace.id, request.principal.id, id, requireIdempotencyKey(key), body);
    response.status(result.statusCode).json(result.response);
  }

  @Get('audits')
  listAudits(@Param('wid') wid: string) {
    return this.reviews.listAudits(wid);
  }

  @Get('audits/:id')
  async getAudit(@Param('wid') wid: string, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    const audit = await this.reviews.getAudit(wid, id);
    response.set({ ETag: `"${audit.version}"`, 'Cache-Control': 'no-store' });
    return audit;
  }

  @Sse('audits/:id/events')
  async auditEvents(@Param('wid') wid: string, @Param('id') id: string, @Headers('last-event-id') cursor?: string) {
    const after = parseOperationCursor(cursor);
    const status = await this.reviews.extractionStatus(wid, id);
    return this.events.stream(wid, id, after, status === 'LEGACY' || isTerminalOperation(status));
  }

  @Post('audits/:id/reviews')
  @Scopes()
  @Roles('OWNER', 'MANAGER', 'OPERATOR', 'REVIEWER')
  async reviewAudit(
    @Req() request: AuthorizedWorkspaceRequest, @Res() response: Response, @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined, @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: reviewSchema }) body: z.infer<typeof reviewSchema>,
  ) {
    const result = await this.reviews.review(request, id, requireVersion(ifMatch, 'audit'), requireIdempotencyKey(key), body);
    const reviewed = result.response as { version: number };
    response.set('ETag', `"${reviewed.version}"`).status(result.statusCode).json(result.response);
  }

  @Get('tasks/assignees')
  @Scopes()
  @Roles('OWNER', 'MANAGER')
  async assignees(@Param('wid') workspaceId: string) {
    const eligible = await prisma.membership.findMany({
      where: { workspaceId, revokedAt: null, role: { in: ['OWNER', 'MANAGER', 'OPERATOR'] } },
      select: { user: { select: { id: true, displayName: true } } },
      orderBy: [{ user: { displayName: 'asc' } }, { userId: 'asc' }], take: 250,
    });
    return eligible.map(({ user }) => user);
  }

  @Patch('tasks/:id')
  @Scopes()
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  patchTask(@Req() request: AuthorizedWorkspaceRequest, @Param('id') id: string, @Body({ schema: taskPatchSchema }) body: z.infer<typeof taskPatchSchema>) {
    return this.reviews.updateTask(request, id, body);
  }

  @Get('tasks')
  tasks(@Param('wid') wid: string) {
    return listTasks(wid);
  }

  @Get('tasks/export')
  async exportTasks(@Param('wid') wid: string, @Query({ schema: exportSchema }) { format }: z.infer<typeof exportSchema>, @Res() response: Response) {
    const rows = exportRows(await listTasks(wid));
    response.attachment(`rayon-tasks.${format}`);
    if (format === 'csv') response.type('text/csv').send(taskCsv(rows));
    else response.json(rows);
  }
}
