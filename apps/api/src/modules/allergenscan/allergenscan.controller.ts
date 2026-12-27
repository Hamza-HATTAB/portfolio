import {
  Body, Controller, Get, Header, Headers, Param, Patch, Post, Query, Req, Res, Sse, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { AuthGuard } from '../../auth/auth.guard';
import { Roles, Scopes, type AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { RolesGuard } from '../../auth/roles.guard';
import { WorkspaceGuard } from '../../auth/workspace.guard';
import { requireIdempotencyKey } from '../../jobs/idempotency.service';
import { isTerminalOperation, OperationEventsService, parseOperationCursor } from '../../jobs/operation-events.service';
import { RateLimitGuard } from '../../lib/rate-limit.guard';
import {
  correctionSchema, dishEvidenceQuerySchema, deliveryQuerySchema, deliverySchema, dishRevisionSchema, dishSchema, establishmentPatchSchema,
  establishmentSchema, matrixExportSchema, matrixQuerySchema, productPatchSchema, productSchema,
  scanQuerySchema, scanSchema, signSchema, supplierPatchSchema, supplierSchema,
} from './allergenscan.schemas';
import { AllergenScanService } from './allergenscan.service';
import { DeliveryService } from './delivery.service';
import { DishRevisionService } from './dish-revision.service';
import { LabelExtractionProcessor } from './label-extraction.processor';
import { LabelReviewService } from './label-review.service';
import { MatrixService } from './matrix.service';
import { SupplierService } from './supplier.service';

@Controller('v1/workspaces/:wid/allergen')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
@Scopes('allergen:read')
export class AllergenScanController {
  constructor(
    private readonly scans: AllergenScanService,
    private readonly suppliers: SupplierService,
    private readonly deliveries: DeliveryService,
    private readonly extraction: LabelExtractionProcessor,
    private readonly reviews: LabelReviewService,
    private readonly dishes: DishRevisionService,
    private readonly matrix: MatrixService,
    private readonly events: OperationEventsService,
  ) {}

  @Get('establishments')
  listEstablishments(@Param('wid') wid: string) {
    return this.scans.listEstablishments(wid);
  }

  @Post('establishments')
  @Roles('OWNER', 'MANAGER')
  @Scopes('allergen:write')
  createEstablishment(
    @Req() req: AuthorizedWorkspaceRequest,
    @Body({ schema: establishmentSchema }) body: z.infer<typeof establishmentSchema>,
  ) {
    return this.scans.createEstablishment(req, body);
  }

  @Patch('establishments/:id')
  @Roles('OWNER', 'MANAGER')
  @Scopes('allergen:write')
  patchEstablishment(
    @Req() req: AuthorizedWorkspaceRequest,
    @Param('id') id: string,
    @Body({ schema: establishmentPatchSchema }) body: z.infer<typeof establishmentPatchSchema>,
  ) {
    return this.scans.patchEstablishment(req, id, body);
  }

  @Get('suppliers')
  listSuppliers(@Param('wid') wid: string) {
    return this.suppliers.list(wid);
  }

  @Post('suppliers')
  @Roles('OWNER', 'MANAGER')
  @Scopes('allergen:write')
  createSupplier(
    @Req() req: AuthorizedWorkspaceRequest,
    @Body({ schema: supplierSchema }) body: z.infer<typeof supplierSchema>,
  ) {
    return this.suppliers.create(req, body);
  }

  @Patch('suppliers/:id')
  @Roles('OWNER', 'MANAGER')
  @Scopes('allergen:write')
  patchSupplier(
    @Req() req: AuthorizedWorkspaceRequest,
    @Param('id') id: string,
    @Body({ schema: supplierPatchSchema }) body: z.infer<typeof supplierPatchSchema>,
  ) {
    return this.suppliers.patch(req, id, body);
  }

  @Get('suppliers/:id/products')
  listProducts(@Param('wid') wid: string, @Param('id') id: string) {
    return this.suppliers.listProducts(wid, id);
  }

  @Post('suppliers/:id/products')
  @Roles('OWNER', 'MANAGER')
  @Scopes('allergen:write')
  createProduct(
    @Req() req: AuthorizedWorkspaceRequest,
    @Param('id') id: string,
    @Body({ schema: productSchema }) body: z.infer<typeof productSchema>,
  ) {
    return this.suppliers.createProduct(req, id, body);
  }

  @Patch('suppliers/:supplierId/products/:id')
  @Roles('OWNER', 'MANAGER')
  @Scopes('allergen:write')
  patchProduct(
    @Req() req: AuthorizedWorkspaceRequest,
    @Param('supplierId') supplierId: string,
    @Param('id') id: string,
    @Body({ schema: productPatchSchema }) body: z.infer<typeof productPatchSchema>,
  ) {
    return this.suppliers.patchProduct(req, supplierId, id, body);
  }

  @Get('deliveries')
  listDeliveries(@Param('wid') wid: string, @Query({ schema: deliveryQuerySchema }) query: z.infer<typeof deliveryQuerySchema>) {
    return this.deliveries.list(wid, query.cursor, query.establishmentId);
  }

  @Post('establishments/:id/deliveries')
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  @Scopes('allergen:write')
  createDelivery(
    @Req() req: AuthorizedWorkspaceRequest,
    @Param('id') id: string,
    @Body({ schema: deliverySchema }) body: z.infer<typeof deliverySchema>,
  ) {
    return this.deliveries.create(req, id, body);
  }

  @UseGuards(RateLimitGuard)
  @Post('delivery-lines/:id/scans')
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  @Scopes('allergen:write')
  async queueScan(
    @Req() req: AuthorizedWorkspaceRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body({ schema: scanSchema }) body: z.infer<typeof scanSchema>,
  ) {
    const result = await this.extraction.submit(req, id, body.assetId, key, body.photos);
    res.status(result.statusCode).json(result.response);
  }

  @Get('scans')
  listScans(@Param('wid') wid: string, @Query({ schema: scanQuerySchema }) query: z.infer<typeof scanQuerySchema>) {
    return this.scans.listScans(wid, query);
  }

  @Get('scans/:id')
  async getScan(@Param('wid') wid: string, @Param('id') id: string, @Res() res: Response) {
    const result = await this.scans.getScan(wid, id);
    if (result.currentRevision && 'version' in result.currentRevision) {
      res.set('ETag', `"${result.currentRevision.version}"`);
    }
    res.json(result);
  }

  @Sse('scans/:id/events')
  async streamScanEvents(
    @Param('wid') wid: string,
    @Param('id') id: string,
    @Headers('last-event-id') lastEventId: string | undefined,
    @Query('cursor') cursor: string | undefined,
  ) {
    const after = parseOperationCursor(lastEventId ?? cursor);
    const status = await this.scans.extractionStatus(wid, id);
    return this.events.stream(wid, id, after, isTerminalOperation(status));
  }

  @Get('scans/:id/revisions')
  getRevisions(@Param('wid') wid: string, @Param('id') id: string) {
    return this.scans.getRevisions(wid, id);
  }

  @Post('scans/:id/revisions')
  @Roles('OWNER', 'MANAGER', 'OPERATOR', 'REVIEWER')
  @Scopes('allergen:write')
  async createRevision(
    @Req() req: AuthorizedWorkspaceRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Body({ schema: correctionSchema }) body: z.infer<typeof correctionSchema>,
  ) {
    const revision = await this.reviews.createCorrection(req, id, body);
    res.set('ETag', `"${revision.version}"`).status(201).json(revision);
  }

  @Post('label-revisions/:id/sign')
  @Scopes()
  @Roles('OWNER', 'MANAGER', 'REVIEWER')
  async signRevision(
    @Req() req: AuthorizedWorkspaceRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: signSchema }) body: z.infer<typeof signSchema>,
  ) {
    const signed = await this.reviews.signRevision(req, id, ifMatch, body);
    res.set('ETag', `"${signed.version}"`).status(200).json(signed);
  }

  @Get('label-revisions/:id/affected-dishes')
  affectedDishes(@Param('wid') wid: string, @Param('id') id: string) {
    return this.reviews.affectedDishes(wid, id);
  }

  @Post('establishments/:id/dishes')
  @Roles('OWNER', 'MANAGER')
  @Scopes('allergen:write')
  createDish(
    @Req() req: AuthorizedWorkspaceRequest,
    @Param('id') id: string,
    @Body({ schema: dishSchema }) body: z.infer<typeof dishSchema>,
  ) {
    return this.dishes.createDish(req, id, body);
  }

  @Post('dishes/:id/revisions')
  @Roles('OWNER', 'MANAGER', 'REVIEWER')
  @Scopes('allergen:write')
  async createDishRevision(
    @Req() req: AuthorizedWorkspaceRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Body({ schema: dishRevisionSchema }) body: z.infer<typeof dishRevisionSchema>,
  ) {
    const revision = await this.dishes.createRevision(req, id, body);
    res.set('ETag', `"${revision.version}"`).status(201).json(revision);
  }

  @Post('dish-revisions/:id/publish')
  @Scopes()
  @Roles('OWNER', 'MANAGER', 'REVIEWER')
  async publishDishRevision(
    @Req() req: AuthorizedWorkspaceRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
  ) {
    const published = await this.dishes.publishRevision(req, id, ifMatch);
    res.set('ETag', `"${published.version}"`).status(200).json(published);
  }

  @Get('dish-revisions/:id/evidence')
  @Header('Cache-Control', 'private, no-store')
  dishEvidence(@Param('wid') wid: string, @Param('id') id: string,
    @Query({ schema: dishEvidenceQuerySchema }) query: z.infer<typeof dishEvidenceQuerySchema>) {
    return this.matrix.dishEvidence(wid, id, query.category);
  }

  @Get('establishments/:id/matrix')
  getMatrix(
    @Param('wid') wid: string,
    @Param('id') id: string,
    @Query({ schema: matrixQuerySchema }) query: z.infer<typeof matrixQuerySchema>,
  ) {
    return this.matrix.getMatrix(wid, id, query);
  }

  @Get('establishments/:id/matrix/export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async exportMatrixCsv(
    @Param('wid') wid: string,
    @Param('id') id: string,
    @Query({ schema: matrixExportSchema }) query: z.infer<typeof matrixExportSchema>,
    @Res() res: Response,
  ) {
    const { csv, evidenceSources } = await this.matrix.exportMatrixCsv(wid, id, query);
    res.setHeader('X-Evidence-Sources', evidenceSources.join(', '));
    res.attachment(`allergen-matrix-${id}.csv`).type('text/csv; charset=utf-8').send(csv);
  }
}
