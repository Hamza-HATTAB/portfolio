import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CatalogSkuRecordSchema, compareShelfBayDeterministically, ShelfCoverageSchema,
  type ObservedShelfTag,
} from '@portfolio/contracts';
import { z } from 'zod';
import { hashJson, IdempotencyService } from '../../jobs/idempotency.service';
import { isTerminalOperation, lockShelfAudit, OperationEventsService } from '../../jobs/operation-events.service';
import type { OperationJob } from '../../jobs/outbox-dispatcher.service';
import { prisma } from '../../lib/prisma';
import { extractStructuredVision } from '../../lib/vision';
import { AssetsService } from '../../media/assets.service';
import { AssortmentService } from './assortment.service';
import { activeBay } from './catalog.service';
import { captureSchema } from './rayonpulse.schemas';

export const SHELF_EXTRACTION_JOB = 'rayon.shelf.extract';
const mimeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp']);
const boxSchema = z.object({
  x: z.number().min(0).max(1), y: z.number().min(0).max(1),
  w: z.number().positive().max(1), h: z.number().positive().max(1),
}).refine(({ x, y, w, h }) => x + w <= 1.000001 && y + h <= 1.000001);

const extractionSchema = z.object({
  items: z.array(z.object({
    rawText: z.string().trim().min(1).max(500),
    ean13: z.string().trim().max(50).nullish(),
    packText: z.string().trim().min(1).max(120).nullish(),
    shelfCents: z.number().int().min(0).max(2_147_483_647).nullish(),
    promoText: z.string().trim().min(1).max(300).nullish(),
    facings: z.number().int().min(0).max(2_147_483_647).nullish(),
    box: boxSchema.nullish(),
    confidence: z.number().min(0).max(1).nullish(),
    uncertain: z.boolean().optional(),
  })).max(250),
});

const snapshotSchema = z.object({
  schemaVersion: z.literal(1),
  coverage: ShelfCoverageSchema,
  catalog: z.array(CatalogSkuRecordSchema),
});

export const shelfAuditPath = (workspaceId: string, id: string) =>
  `/v1/workspaces/${encodeURIComponent(workspaceId)}/rayon/audits/${id}`;

@Injectable()
export class ShelfExtractionProcessor {
  constructor(
    private readonly assets: AssetsService,
    private readonly assortment: AssortmentService,
    private readonly events: OperationEventsService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async submit(workspaceId: string, principalId: string, bayId: string, key: string, capture: z.infer<typeof captureSchema>) {
    const input = { ...capture, capturedAt: new Date(capture.capturedAt).toISOString(), bayId };
    const inputHash = hashJson(input);
    let notify: (() => Promise<void>) | undefined;
    const result = await this.idempotency.executeIdempotent({
      workspaceId, principalId, operation: SHELF_EXTRACTION_JOB, key, requestHash: inputHash,
    }, async (tx) => {
      const bay = await activeBay(tx, workspaceId, bayId);
      const asset = await tx.evidenceAsset.findUnique({ where: { id: input.assetId, workspaceId } });
      if (!asset) throw new NotFoundException('Evidence asset was not found');
      if (asset.status !== 'READY' || !asset.sha256) throw new ConflictException('Evidence asset is not ready');
      if (!mimeSchema.safeParse(asset.mime).success) throw new BadRequestException('Evidence must be an image');

      const capturedAt = new Date(input.capturedAt);
      const comparisonSnapshot = await this.assortment.snapshot(tx, bay, capturedAt, input.coverage);
      const audit = await tx.shelfAudit.create({ data: {
        workspaceId, bayId, bayCode: bay.code, assetId: asset.id, imageSha256: asset.sha256,
        capturedAt, coverage: input.coverage, comparisonSnapshot, extractionStatus: 'QUEUED', reviewStatus: 'PENDING',
      } });
      await tx.outboxEvent.create({ data: {
        workspaceId, type: SHELF_EXTRACTION_JOB, aggregateId: audit.id, aggregateVersion: audit.version,
        payload: { inputHash, input },
      } });
      notify = (await this.events.appendEvent(tx, workspaceId, audit.id, 'queued', { status: 'QUEUED' }, 'shelf')).publishAfterCommit;
      const statusUrl = shelfAuditPath(workspaceId, audit.id);
      return { statusCode: 202, response: { id: audit.id, status: audit.extractionStatus, statusUrl, eventsUrl: `${statusUrl}/events` } };
    });
    await notify?.();
    return result;
  }

  async extract(assetId: string, workspaceId: string, mimeType: z.infer<typeof mimeSchema>) {
    const image = await this.assets.view(assetId, workspaceId);
    const chunks: Buffer[] = [];
    for await (const chunk of image.getStream()) chunks.push(Buffer.from(chunk));
    const extracted = await extractStructuredVision({
      imageBase64: Buffer.concat(chunks).toString('base64'),
      mimeType,
      prompt: 'Return a JSON object with items for visible shelf tags only. For each item provide rawText (product name as visible), '
        + 'ean13 (digits from a readable barcode only), packText (visible quantity, unit and multipack count), shelfCents (integer '
        + 'price in minor currency units for the displayed offer), promoText (actual offer text including any loyalty eligibility, '
        + 'or null for a regular tag), facings (visible count), box (optional normalized x,y,w,h), and uncertain (boolean). '
        + 'Use null for unreadable optional evidence. Do not infer products, missing items, eligibility, barcodes or prices.',
      schema: extractionSchema,
      signal: AbortSignal.timeout(45_000),
      fallback: () => { throw new Error('Shelf vision extraction unavailable or invalid'); },
    });
    return extracted.data.items;
  }

  async run({ workspaceId, operationId }: OperationJob) {
    const started = await prisma.$transaction(async (tx) => {
      const { status } = await lockShelfAudit(tx, workspaceId, operationId);
      if (isTerminalOperation(status) || status === 'LEGACY') return;
      const audit = await tx.shelfAudit.findUniqueOrThrow({
        where: { workspaceId, id: operationId }, include: { asset: { select: { mime: true } } },
      });
      if (status === 'RUNNING') return { audit };
      await tx.shelfAudit.update({ where: { id: operationId, workspaceId }, data: { extractionStatus: 'RUNNING' } });
      const event = await this.events.appendEvent(tx, workspaceId, operationId, 'started', { status: 'RUNNING' }, 'shelf');
      return { audit, notify: event.publishAfterCommit };
    });
    if (!started) return;
    await started.notify?.();

    const snapshot = snapshotSchema.parse(started.audit.comparisonSnapshot);
    if (!started.audit.assetId) throw new Error('Shelf audit has no evidence asset');
    const items = await this.extract(started.audit.assetId, workspaceId, mimeSchema.parse(started.audit.asset?.mime));
    const observed: ObservedShelfTag[] = items.map((item) => ({
      detectedLabel: item.rawText, packSizeLabel: item.packText ?? null, ean13: item.ean13 ?? null,
      shelfPriceCents: item.shelfCents ?? null, promoTagPresent: Boolean(item.promoText), promoText: item.promoText,
      facings: item.facings, observationStatus: item.uncertain ? 'UNCERTAIN' : 'OBSERVED',
    }));
    const diff = compareShelfBayDeterministically(observed, snapshot.catalog, snapshot.coverage);
    const completed = await prisma.$transaction(async (tx) => {
      const { status } = await lockShelfAudit(tx, workspaceId, operationId);
      if (status !== 'RUNNING') return;
      const observations = await tx.shelfObservation.createManyAndReturn({
        data: items.map(({ uncertain, box, ...item }, ordinal) => ({
          ...item, ...(box && { box }), ordinal, source: 'VISION', workspaceId, auditId: operationId,
        })),
        select: { id: true, ordinal: true },
      });
      const observationIds = new Map(observations.map(({ id, ordinal }) => [ordinal, id]));
      await tx.shelfFinding.createMany({
        data: diff.findings.map((finding) => ({
          workspaceId, auditId: operationId, skuId: finding.skuId,
          observationId: finding.observationOrdinal === null ? null : observationIds.get(finding.observationOrdinal),
          issue: finding.issueType, reason: finding.reason,
          expectedCents: finding.expectedPriceCents, actualCents: finding.shelfPriceCents,
        })),
      });
      await tx.shelfAudit.update({
        where: { id: operationId, workspaceId },
        data: { extractionStatus: 'COMPLETE', reviewStatus: diff.reviewStatus },
      });
      return this.events.appendEvent(tx, workspaceId, operationId, 'completed', {
        status: 'COMPLETE', reviewStatus: diff.reviewStatus, findingCount: diff.findings.length,
      }, 'shelf');
    });
    await completed?.publishAfterCommit();
  }

  async fail({ workspaceId, operationId }: OperationJob) {
    const failed = await prisma.$transaction(async (tx) => {
      const { status } = await lockShelfAudit(tx, workspaceId, operationId);
      if (isTerminalOperation(status) || status === 'LEGACY') return;
      await tx.shelfAudit.update({
        where: { id: operationId, workspaceId },
        data: { extractionStatus: 'FAILED', reviewStatus: 'UNAVAILABLE' },
      });
      return this.events.appendEvent(tx, workspaceId, operationId, 'failed', {
        status: 'FAILED', failureCode: 'SHELF_EXTRACTION_FAILED',
      }, 'shelf');
    });
    await failed?.publishAfterCommit();
  }
}
