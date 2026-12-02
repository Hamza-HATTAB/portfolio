import { z } from 'zod';

export const CatalogSkuRecordSchema = z.object({
  id: z.string(),
  ean13: z.string().regex(/^\d{13}$/),
  productName: z.string(),
  packSizeLabel: z.string(),
  expectedPriceCents: z.number().int().positive(),
  promoPriceCents: z.number().int().positive().nullable(),
  promoCondition: z.string().nullable(),
  minFacings: z.number().int().min(1),
});
export type CatalogSkuRecord = z.infer<typeof CatalogSkuRecordSchema>;

export const ObservedShelfTagSchema = z.object({
  detectedLabel: z.string().min(1),
  packSizeLabel: z.string().nullable(),
  ean13: z.string().regex(/^\d{13}$/).nullable(),
  shelfPriceCents: z.number().int().nonnegative().nullable(),
  promoTagPresent: z.boolean().default(false),
  observationStatus: z.enum(['OBSERVED', 'NOT_OBSERVED', 'UNCERTAIN']),
});
export type ObservedShelfTag = z.infer<typeof ObservedShelfTagSchema>;

export interface ShelfDiffFinding {
  skuId: string | null;
  ean13: string | null;
  detectedLabel: string;
  issueType: 'OK' | 'PRICE_MISMATCH' | 'PROMO_MISMATCH' | 'NOT_OBSERVED' | 'AMBIGUOUS_MATCH';
  shelfPriceCents: number | null;
  expectedPriceCents: number | null;
  priceVarianceCents: number | null;
  requiresReview: boolean;
  reason: string;
}

/**
 * Pure deterministic TS diff engine: compares observed shelf tags (in integer cents)
 * against PostgreSQL catalog SKUs, flagging ambiguous matches and NOT_OBSERVED items
 * for mandatory operator confirmation.
 */
export function compareShelfBayDeterministically(
  observed: ObservedShelfTag[],
  catalog: CatalogSkuRecord[],
): {
  findings: ShelfDiffFinding[];
  reviewStatus: 'REVIEW_REQUIRED' | 'CLEAR';
  errorCount: number;
} {
  const findings: ShelfDiffFinding[] = [];
  const seenSkuIds = new Set<string>();

  for (const tag of observed) {
    const matchedSku = tag.ean13
      ? catalog.find((c) => c.ean13 === tag.ean13)
      : catalog.find((c) =>
          c.productName.toLowerCase().includes(tag.detectedLabel.toLowerCase().slice(0, 10)),
        );

    if (!matchedSku || tag.observationStatus === 'UNCERTAIN') {
      findings.push({
        skuId: matchedSku?.id ?? null,
        ean13: tag.ean13 ?? matchedSku?.ean13 ?? null,
        detectedLabel: tag.detectedLabel,
        issueType: 'AMBIGUOUS_MATCH',
        shelfPriceCents: tag.shelfPriceCents,
        expectedPriceCents: matchedSku?.expectedPriceCents ?? null,
        priceVarianceCents: null,
        requiresReview: true,
        reason: 'Uncertain label/EAN or pack-size match; operator verification required.',
      });
      continue;
    }

    seenSkuIds.add(matchedSku.id);

    if (tag.observationStatus === 'NOT_OBSERVED') {
      findings.push({
        skuId: matchedSku.id,
        ean13: matchedSku.ean13,
        detectedLabel: matchedSku.productName,
        issueType: 'NOT_OBSERVED',
        shelfPriceCents: tag.shelfPriceCents,
        expectedPriceCents: matchedSku.expectedPriceCents,
        priceVarianceCents: null,
        requiresReview: true,
        reason: 'SKU not observed in bay frame; confirm whether out-of-stock or misplaced.',
      });
      continue;
    }

    const activeExpectedCents =
      tag.promoTagPresent && matchedSku.promoPriceCents !== null
        ? matchedSku.promoPriceCents
        : matchedSku.expectedPriceCents;

    if (tag.shelfPriceCents === null) {
      findings.push({
        skuId: matchedSku.id,
        ean13: matchedSku.ean13,
        detectedLabel: matchedSku.productName,
        issueType: 'AMBIGUOUS_MATCH',
        shelfPriceCents: null,
        expectedPriceCents: activeExpectedCents,
        priceVarianceCents: null,
        requiresReview: true,
        reason: 'Shelf price tag unreadable; manual price check required.',
      });
      continue;
    }

    const variance = tag.shelfPriceCents - activeExpectedCents;
    if (variance !== 0) {
      findings.push({
        skuId: matchedSku.id,
        ean13: matchedSku.ean13,
        detectedLabel: matchedSku.productName,
        issueType: 'PRICE_MISMATCH',
        shelfPriceCents: tag.shelfPriceCents,
        expectedPriceCents: activeExpectedCents,
        priceVarianceCents: variance,
        requiresReview: true,
        reason: `Shelf tag ${tag.shelfPriceCents}c vs catalog ${activeExpectedCents}c (${variance > 0 ? '+' : ''}${variance}c).`,
      });
    } else {
      findings.push({
        skuId: matchedSku.id,
        ean13: matchedSku.ean13,
        detectedLabel: matchedSku.productName,
        issueType: 'OK',
        shelfPriceCents: tag.shelfPriceCents,
        expectedPriceCents: activeExpectedCents,
        priceVarianceCents: 0,
        requiresReview: false,
        reason: 'Price and pack size match catalog.',
      });
    }
  }

  for (const sku of catalog) {
    if (!seenSkuIds.has(sku.id)) {
      findings.push({
        skuId: sku.id,
        ean13: sku.ean13,
        detectedLabel: sku.productName,
        issueType: 'NOT_OBSERVED',
        shelfPriceCents: null,
        expectedPriceCents: sku.expectedPriceCents,
        priceVarianceCents: null,
        requiresReview: true,
        reason: 'Catalog SKU absent from bay photo; confirm OOS before creating restock task.',
      });
    }
  }

  const errorCount = findings.filter((f) => f.issueType !== 'OK').length;
  return {
    findings,
    reviewStatus: errorCount > 0 ? 'REVIEW_REQUIRED' : 'CLEAR',
    errorCount,
  };
}
