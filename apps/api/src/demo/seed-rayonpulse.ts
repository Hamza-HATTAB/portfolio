import type { Prisma } from '../generated/prisma/client';
import { AssortmentService } from '../modules/rayonpulse/assortment.service';
import { persistShelfFindings, shelfExtractionSchema } from '../modules/rayonpulse/shelf-extraction.processor';
import { actionForIssue } from '../modules/rayonpulse/shelf-review.service';
import { demoManifest, demoWorkspace as workspaceId, fixtureId } from './demo-manifest';
import { shelfFixture } from './shelf-replay.service';

export async function seedRayonPulse(tx: Prisma.TransactionClient, actorId: string) {
  const storeId = fixtureId('lyon-store');
  const at = new Date(demoManifest().capturedAt);
  const validFrom = new Date('2026-11-01T00:00:00Z');
  const bayId = fixtureId('bay-a04');
  await tx.store.createMany({ data: [{
    id: storeId, workspaceId, code: 'DEMO-LYON', name: 'Épicerie Lyon Presqu’île', timeZone: 'Europe/Paris', createdAt: validFrom,
  }], skipDuplicates: true });
  await tx.bay.createMany({ data: [
    { id: bayId, code: 'A04', name: 'Petit-déjeuner' },
    { id: fixtureId('bay-a05'), code: 'A05', name: 'Épicerie sèche' },
  ].map(bay => ({ ...bay, storeId, workspaceId, createdAt: validFrom })), skipDuplicates: true });
  const rows = [
    ['2900400000014', 'Muesli', 500, 349, 3],
    ['2900400000021', 'Café', 250, 529, 2],
    ['2900400000038', 'Thé', 80, 289, 2],
    ['2900400000045', 'Granola', 400, 459, 2],
  ] as const;
  for (const [index, [ean13, productName, packQuantity, baseCents, minFacings]] of rows.entries()) {
    const sku = await tx.catalogSku.upsert({
      where: { workspaceId_ean13: { workspaceId, ean13 } }, update: {},
      create: { id: fixtureId(`sku-${index}`), workspaceId, ean13, productName, packQuantity, packUnit: 'g', minFacings },
    });
    await tx.bayAssortment.createMany({
      data: [{ id: fixtureId(`assortment-${index}`), workspaceId, bayId, skuId: sku.id, minFacings, validFrom }],
      skipDuplicates: true,
    });
    await tx.storePrice.createMany({
      data: [{ id: fixtureId(`price-${index}`), workspaceId, storeId, skuId: sku.id, baseCents, validFrom }],
      skipDuplicates: true,
    });
    if (index === 1) await tx.promotion.createMany({
      data: [{ id: fixtureId('promo-loyalty'), workspaceId, storeId, skuId: sku.id, kind: 'LOYALTY', priceCents: 469,
        conditionText: 'Carte fidélité', startsAt: validFrom, endsAt: new Date('2027-01-01T00:00:00Z') }],
      skipDuplicates: true,
    });
  }

  const bay = await tx.bay.findUniqueOrThrow({ where: { id: bayId, workspaceId } });
  const primary = shelfExtractionSchema.parse(shelfFixture()).items;
  const observations = {
    shelf: primary,
    'shelf-clear': primary.map((item, index) => index === 0 ? { ...item, shelfCents: 349, facings: 3 }
      : index === 1 ? { ...item, promoText: 'Carte fidélité' } : item),
    'shelf-ambiguous': primary.map((item, index) => index === 2 ? { ...item, packText: '100 g' } : item),
  };
  for (let index = 0; index < 12; index++) {
    const id = fixtureId(`audit-${index}`);
    if (await tx.shelfAudit.findUnique({ where: { id, workspaceId } })) continue;
    const fixture = index === 10 ? 'shelf-clear' : index === 11 ? 'shelf-ambiguous' : 'shelf';
    const coverage = index % 2 === 0 && fixture !== 'shelf-clear' ? 'FULL_BAY' : 'PARTIAL';
    const assetId = fixtureId(fixture);
    const asset = await tx.evidenceAsset.findUniqueOrThrow({ where: { id: assetId, workspaceId } });
    if (!asset.sha256) throw new Error('Shelf evidence is missing its hash');
    const capturedAt = new Date(at.getTime() - index * 86_400_000);
    const comparisonSnapshot = await new AssortmentService().snapshot(tx, bay, capturedAt, coverage);
    await tx.shelfAudit.create({ data: {
      id, workspaceId, bayId, bayCode: bay.code, assetId, imageSha256: asset.sha256, capturedAt, coverage,
      comparisonSnapshot, extractionStatus: 'COMPLETE', source: 'REPLAY', createdAt: capturedAt, updatedAt: capturedAt,
    } });
    const { reviewStatus } = await persistShelfFindings(tx, workspaceId, id, observations[fixture], comparisonSnapshot, true);
    if (index < 2 || fixture === 'shelf-ambiguous' || reviewStatus !== 'REVIEW_REQUIRED') {
      await tx.shelfAudit.update({ where: { id, workspaceId }, data: { reviewStatus, updatedAt: capturedAt } });
      continue;
    }
    const findings = await tx.shelfFinding.findMany({
      where: { workspaceId, auditId: id, issue: { not: 'OK' } }, include: { sku: true, observation: true }, orderBy: { id: 'asc' },
    });
    for (const [ordinal, finding] of findings.entries()) {
      const kind = actionForIssue[finding.issue];
      await tx.shelfFinding.update({ where: { id: finding.id }, data: {
        decision: kind ? 'CONFIRMED' : 'DISMISSED', decidedAt: capturedAt, decidedById: actorId,
        decisionReason: 'Exercice de démonstration',
      } });
      if (kind) await tx.restockTask.create({ data: {
        id: fixtureId(`task-${index}-${ordinal}`), workspaceId, shelfAuditId: id, findingId: finding.id, storeId, bayId,
        kind, issueType: finding.issue, confirmed: true, createdAt: capturedAt, ean13: finding.sku?.ean13,
        detectedLabel: finding.sku?.productName ?? finding.observation?.rawText ?? 'Référence à vérifier',
        shelfPriceCents: finding.actualCents, expectedPriceCents: finding.expectedCents,
      } });
    }
    await tx.shelfAudit.update({ where: { id, workspaceId }, data: {
      reviewStatus: 'REVIEWED', version: 2, reviewedById: actorId, reviewedAt: capturedAt, updatedAt: capturedAt,
    } });
    await tx.auditEvent.create({ data: {
      id: fixtureId(`rayon-review-${index}`), workspaceId, actorId, actorType: 'USER', action: 'rayon.audit.review',
      entityType: 'ShelfAudit', entityId: id, entityVersion: 2, requestId: fixtureId('seed'), occurredAt: capturedAt,
      after: { source: 'REPLAY', reviewStatus: 'REVIEWED' },
    } });
  }
}
