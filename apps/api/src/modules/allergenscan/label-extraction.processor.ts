import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ANNEX_II_RULESET_VERSION, parseLabelDateFr } from '@portfolio/contracts';
import { z } from 'zod';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { hashJson, IdempotencyService, requireIdempotencyKey } from '../../jobs/idempotency.service';
import { isTerminalOperation, lockAllergenScan, OperationEventsService } from '../../jobs/operation-events.service';
import type { OperationJob } from '../../jobs/outbox-dispatcher.service';
import { prisma } from '../../lib/prisma';
import { extractStructuredVision } from '../../lib/vision';
import { AssetsService } from '../../media/assets.service';
import { auditAllergen } from './allergenscan.persistence';
import { visionLabelSchema } from './allergenscan.schemas';
import { createLabelEvidence } from './label-evidence';

export const LABEL_EXTRACTION_JOB = 'allergen.label.extract';
const imageMime = z.enum(['image/jpeg', 'image/png', 'image/webp']);

@Injectable()
export class LabelExtractionProcessor {
  constructor(
    private readonly assets: AssetsService,
    private readonly idempotency: IdempotencyService,
    private readonly events: OperationEventsService,
  ) {}

  async submit(ctx: AuthorizedWorkspaceRequest, deliveryLineId: string, assetId: string, header?: string) {
    const workspaceId = ctx.workspace.id;
    const input = { deliveryLineId, assetId };
    const inputHash = hashJson(input);
    const key = header === undefined ? inputHash : requireIdempotencyKey(header);
    let notify: (() => Promise<void>) | undefined;
    const result = await this.idempotency.executeIdempotent({
      operation: LABEL_EXTRACTION_JOB, key, requestHash: inputHash, workspaceId, principalId: ctx.principal.id,
    }, async (tx) => {
      const line = await tx.deliveryLine.findUnique({ where: { workspaceId, id: deliveryLineId } });
      if (!line) throw new NotFoundException('Delivery line was not found');
      const asset = await tx.evidenceAsset.findUnique({ where: { workspaceId, id: assetId } });
      if (!asset) throw new NotFoundException('Evidence asset was not found');
      if (asset.status !== 'READY' || !asset.sha256) throw new ConflictException('Evidence asset is not ready');
      if (!imageMime.safeParse(asset.mime).success) throw new BadRequestException('Evidence must be an image');

      const scan = await tx.allergenScan.create({ data: {
        workspaceId, establishmentId: line.establishmentId, deliveryLineId, assetId, source: 'ASSET_VISION',
        rawSections: {}, rulesetVersion: ANNEX_II_RULESET_VERSION,
      } });
      await tx.outboxEvent.create({ data: {
        workspaceId, type: LABEL_EXTRACTION_JOB, aggregateId: scan.id, aggregateVersion: 1, payload: { input, inputHash },
      } });
      await auditAllergen(tx, ctx, 'AllergenScan', scan.id, 'allergen.label.queued', 1, input);
      notify = (await this.events.appendEvent(tx, workspaceId, scan.id, 'queued', { status: 'QUEUED' }, 'allergen')).publishAfterCommit;
      const statusUrl = `/v1/workspaces/${encodeURIComponent(workspaceId)}/allergen/scans/${scan.id}`;
      return { statusCode: 202, response: { id: scan.id, status: 'QUEUED', statusUrl, eventsUrl: `${statusUrl}/events` } };
    });
    await notify?.();
    return result;
  }

  async run({ workspaceId, operationId }: OperationJob) {
    const where = { workspaceId, id: operationId };
    const started = await prisma.$transaction(async (tx) => {
      const { status } = await lockAllergenScan(tx, workspaceId, operationId);
      if (isTerminalOperation(status)) return;
      const scan = await tx.allergenScan.findUniqueOrThrow({
        where, include: { asset: { select: { mime: true } } },
      });
      if (status === 'RUNNING') return { scan };
      await tx.allergenScan.update({ where, data: { extractionStatus: 'RUNNING' } });
      const event = await this.events.appendEvent(tx, workspaceId, operationId, 'started', { status: 'RUNNING' }, 'allergen');
      return { scan, notify: event.publishAfterCommit };
    });
    if (!started) return;
    await started.notify?.();

    const mimeType = imageMime.parse(started.scan.asset.mime);
    const image = await this.assets.view(started.scan.assetId, workspaceId);
    const chunks: Buffer[] = [];
    for await (const chunk of image.getStream()) chunks.push(Buffer.from(chunk));
    const { data, source } = await extractStructuredVision({
      imageBase64: Buffer.concat(chunks).toString('base64'), mimeType,
      schema: visionLabelSchema, signal: AbortSignal.timeout(45_000),
      prompt: 'Transcribe only text visible on this French product label. Return productName, ingredientsTextFr, '
        + 'precautionaryTextFr, otherTextFr, and dateWording. Keep the original spelling, line breaks, and punctuation. '
        + 'Keep precautionary statements such as "Peut contenir" and "Traces éventuelles" separate from ingredients. '
        + 'For dateWording transcribe the date with its original introductory words or abbreviation if visible. '
        + 'Leave unreadable or absent fields null. Do not infer a date, allergen, missing words, or a concentration.',
      fallback: () => { throw new Error('Label vision extraction unavailable or invalid'); },
    });
    const sections = {
      ingredientsTextFr: data.ingredientsTextFr ?? null,
      precautionaryTextFr: data.precautionaryTextFr ?? null,
      otherTextFr: data.otherTextFr ?? null,
    };
    const date = parseLabelDateFr(data.dateWording);
    const completed = await prisma.$transaction(async (tx) => {
      if ((await lockAllergenScan(tx, workspaceId, operationId)).status !== 'RUNNING') return;
      await tx.allergenScan.update({ where, data: {
        ...date, productName: data.productName ?? null, rawSections: sections, extractionStatus: 'COMPLETE', source,
      } });
      const revision = await tx.labelRevision.create({ data: {
        workspaceId, scanId: operationId, establishmentId: started.scan.establishmentId,
        number: 1, correctedSections: sections, ...date,
      } });
      await createLabelEvidence(tx, workspaceId, revision.id, sections);
      return this.events.appendEvent(tx, workspaceId, operationId, 'completed', {
        status: 'COMPLETE', labelRevisionId: revision.id, reviewRequired: true,
      }, 'allergen');
    });
    await completed?.publishAfterCommit();
  }

  async fail({ workspaceId, operationId }: OperationJob, attempt: number) {
    const failed = await prisma.$transaction(async (tx) => {
      if (isTerminalOperation((await lockAllergenScan(tx, workspaceId, operationId)).status)) return;
      const failureCode = 'LABEL_EXTRACTION_FAILED';
      await tx.allergenScan.update({
        where: { workspaceId, id: operationId }, data: { extractionStatus: 'FAILED', failureCode },
      });
      return this.events.appendEvent(tx, workspaceId, operationId, 'failed', { status: 'FAILED', failureCode, attempt }, 'allergen');
    });
    await failed?.publishAfterCommit();
  }
}
