import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ANNEX_II_RULESET_VERSION, parseLabelDateFr } from '@portfolio/contracts';
import { z } from 'zod';
import type { AuthorizedWorkspaceRequest } from '../../auth/decorators';
import { hashJson, IdempotencyService, requireIdempotencyKey } from '../../jobs/idempotency.service';
import { isTerminalOperation, lockAllergenScan, OperationEventsService } from '../../jobs/operation-events.service';
import type { OperationJob } from '../../jobs/outbox-dispatcher.service';
import { prisma } from '../../lib/prisma';
import { extractStructuredVision, VisionFailure } from '../../lib/vision';
import { replayLabel } from '../../demo/label-replay.service';
import { requireLocalReplay } from '../../demo/fixture-registry';
import { demoManifest } from '../../demo/demo-manifest';
import { AssetsService } from '../../media/assets.service';
import { auditAllergen } from './allergenscan.persistence';
import { labelPhotosSchema, visionLabelSchema } from './allergenscan.schemas';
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

  async submit(ctx: AuthorizedWorkspaceRequest, deliveryLineId: string, assetId: string, header?: string,
    photos?: z.infer<typeof labelPhotosSchema>, replay = false) {
    const workspaceId = ctx.workspace.id;
    if (replay) requireLocalReplay(workspaceId);
    const input = { deliveryLineId, assetId, ...(photos && { photos }), ...(replay && { source: 'REPLAY' }) };
    const inputHash = hashJson(input);
    const key = header === undefined ? inputHash : requireIdempotencyKey(header);
    let notify: (() => Promise<void>) | undefined;
    const result = await this.idempotency.executeIdempotent({
      operation: LABEL_EXTRACTION_JOB, key, requestHash: inputHash, workspaceId, principalId: ctx.principal.id,
    }, async (tx) => {
      const line = await tx.deliveryLine.findUnique({ where: { workspaceId, id: deliveryLineId } });
      if (!line) throw new NotFoundException('Delivery line was not found');
      const assetIds = photos?.map((photo) => photo.assetId) ?? [assetId];
      const assets = await tx.evidenceAsset.findMany({ where: { workspaceId, id: { in: assetIds } } });
      if (assets.length !== assetIds.length) throw new NotFoundException('Evidence asset was not found');
      if (assets.some((asset) => asset.status !== 'READY' || !asset.sha256)) {
        throw new ConflictException('Evidence asset is not ready');
      }
      if (assets.some((asset) => asset.product !== 'allergen' || !imageMime.safeParse(asset.mime).success)) {
        throw new BadRequestException('Evidence must be an AllergenScan image');
      }
      if (replay) {
        const entries = demoManifest().assets;
        const expected = ['label', 'precautionary'];
        if (assetIds.length > expected.length || assetIds.some((id, index) =>
          assets.find(asset => asset.id === id)?.sha256 !== entries.find(entry => entry.key === expected[index])?.sha256)) {
          throw new BadRequestException('Label images are not registered for replay');
        }
      }
      if (assets.reduce((total, asset) => total + (asset.byteLength ?? 0), 0) > 14 * 1024 * 1024) {
        throw new BadRequestException('Combined label images must not exceed 14 MiB');
      }

      const scan = await tx.allergenScan.create({ data: {
        workspaceId, establishmentId: line.establishmentId, deliveryLineId, assetId, source: replay ? 'REPLAY' : 'ASSET_VISION',
        rawSections: {}, photos, rulesetVersion: ANNEX_II_RULESET_VERSION,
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
      const scan = await tx.allergenScan.findUniqueOrThrow({ where });
      if (status === 'RUNNING') return { scan };
      await tx.allergenScan.update({ where, data: { extractionStatus: 'RUNNING' } });
      const event = await this.events.appendEvent(tx, workspaceId, operationId, 'started', { status: 'RUNNING' }, 'allergen');
      return { scan, notify: event.publishAfterCommit };
    });
    if (!started) return;
    await started.notify?.();

    const photos = started.scan.photos === null ? null : labelPhotosSchema.parse(started.scan.photos);
    const images = await Promise.all((photos?.map(({ assetId }) => assetId) ?? [started.scan.assetId]).map(async (id) => {
      const image = await this.assets.view(id, workspaceId);
      const mimeType = imageMime.parse(image.getHeaders().type);
      const chunks: Buffer[] = [];
      for await (const chunk of image.getStream()) chunks.push(Buffer.from(chunk));
      return { imageBase64: Buffer.concat(chunks).toString('base64'), mimeType };
    }));
    const replay = started.scan.source === 'REPLAY';
    let extracted;
    try {
      extracted = replay ? { data: replayLabel(workspaceId, images.map(image => image.imageBase64)), source: 'REPLAY' }
        : await extractStructuredVision({
          ...images[0], additionalImages: images.slice(1),
          schema: visionLabelSchema, signal: AbortSignal.timeout(45_000),
          prompt: 'Transcribe only text visible on this French product label. Return productName, ingredientsTextFr, '
            + 'precautionaryTextFr, otherTextFr, and dateWording. Keep the original spelling, line breaks, and punctuation. '
            + 'Keep precautionary statements such as "Peut contenir" and "Traces éventuelles" separate from ingredients. '
            + 'For dateWording transcribe the date with its original introductory words or abbreviation if visible. '
            + 'Leave unreadable or absent fields null. Do not infer a date, allergen, missing words, or a concentration.'
            + (photos ? ` Photos in order: ${photos.map(({ kind, region, orientation }) =>
              `${kind} (region ${JSON.stringify(region)}, EXIF orientation ${orientation ?? 'unknown'})`).join(', ')}. `
              + 'Region coordinates are relative to the displayed image. A lot reference goes in otherTextFr.' : ''),
        });
    } catch (error) {
      if (!(error instanceof VisionFailure)) throw error;
      await this.fail({ workspaceId, operationId }, 1, error.code);
      return;
    }
    const { data } = extracted;
    const source = replay ? 'REPLAY' : extracted.source === 'gemini_vision' ? 'LIVE' : 'FALLBACK';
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
      await this.events.appendEvent(tx, workspaceId, operationId, 'progress', { stage: 'label_transcribed' }, 'allergen');
      return this.events.appendEvent(tx, workspaceId, operationId, 'completed', {
        status: 'COMPLETE', labelRevisionId: revision.id, reviewRequired: true, source,
      }, 'allergen');
    });
    await completed?.publishAfterCommit();
  }

  async fail({ workspaceId, operationId }: Pick<OperationJob, 'workspaceId' | 'operationId'>, attempt: number, failureCode = 'LABEL_EXTRACTION_FAILED') {
    const failed = await prisma.$transaction(async (tx) => {
      if (isTerminalOperation((await lockAllergenScan(tx, workspaceId, operationId)).status)) return;
      await tx.allergenScan.update({
        where: { workspaceId, id: operationId }, data: { extractionStatus: 'FAILED', failureCode },
      });
      return this.events.appendEvent(tx, workspaceId, operationId, 'failed', { status: 'FAILED', failureCode, attempt }, 'allergen');
    });
    await failed?.publishAfterCommit();
  }
}
