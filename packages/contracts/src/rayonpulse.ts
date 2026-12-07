import { z } from 'zod';
import { compareShelfPrice, normalizeShelfText, type ShelfPromotion } from './promo-rules.ts';

export function isValidEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  return [...value].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0) % 10 === 0;
}

export const PackUnitSchema = z.enum(['mg', 'g', 'kg', 'ml', 'cl', 'dl', 'l', 'ct']);
export const PackQuantitySchema = z.union([z.string(), z.number()]).transform(String)
  .pipe(z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/).refine((value) => Number(value) > 0));
export const PackCountSchema = z.number().int().min(1).max(2_147_483_647);

export const CatalogSkuRecordSchema = z.object({
  id: z.string(),
  ean13: z.string().regex(/^\d{13}$/),
  productName: z.string(),
  packSizeLabel: z.string().optional(),
  packQuantity: PackQuantitySchema.optional(),
  packUnit: PackUnitSchema.optional(),
  packCount: PackCountSchema.optional(),
  expectedPriceCents: z.number().int().positive().nullable(),
  promoPriceCents: z.number().int().positive().nullable().optional(),
  promoCondition: z.string().nullable().optional(),
  promotions: z.array(z.object({
    kind: z.enum(['UNCONDITIONAL', 'LOYALTY']),
    priceCents: z.number().int().positive(),
    conditionText: z.string().nullable().optional(),
  })).optional(),
  minFacings: z.number().int().min(1),
});
export type CatalogSkuRecord = z.input<typeof CatalogSkuRecordSchema>;

export const ShelfCoverageSchema = z.enum(['FULL_BAY', 'PARTIAL']);
export type ShelfCoverage = z.infer<typeof ShelfCoverageSchema>;

export const ObservedShelfTagSchema = z.object({
  detectedLabel: z.string().min(1),
  packSizeLabel: z.string().nullable(),
  ean13: z.string().regex(/^\d{13}$/).nullable(),
  shelfPriceCents: z.number().int().nonnegative().nullable(),
  promoTagPresent: z.boolean().default(false),
  promoText: z.string().nullable().optional(),
  facings: z.number().int().nonnegative().nullable().optional(),
  observationStatus: z.enum(['OBSERVED', 'NOT_OBSERVED', 'UNCERTAIN']),
});
export type ObservedShelfTag = z.infer<typeof ObservedShelfTagSchema>;

export interface ShelfDiffFinding {
  skuId: string | null;
  ean13: string | null;
  observationOrdinal: number | null;
  detectedLabel: string;
  issueType: 'OK' | 'PRICE_MISMATCH' | 'PROMO_MISMATCH' | 'NOT_OBSERVED' | 'AMBIGUOUS_MATCH' | 'LOW_FACINGS';
  shelfPriceCents: number | null;
  expectedPriceCents: number | null;
  priceVarianceCents: number | null;
  requiresReview: boolean;
  reason: string;
}

const packPattern = '(?:(\\d{1,10})\\s*[x×]\\s*)?(\\d{1,12}(?:[.,]\\d{1,6})?)\\s*(mg|kg|g|ml|cl|dl|l|ct)';
const trailingPackPattern = new RegExp(`(?:^|\\s|[([])${packPattern}\\s*[)\\]]?\\s*$`, 'i');
const exactPackPattern = new RegExp(`^${packPattern}$`, 'i');
const units = {
  mg: ['mass', 1n], g: ['mass', 1000n], kg: ['mass', 1_000_000n],
  ml: ['volume', 1n], cl: ['volume', 10n], dl: ['volume', 100n], l: ['volume', 1000n],
  ct: ['count', 1n],
} as const;

function packKey(quantity: string, unit: keyof typeof units, count: number) {
  const [whole, fraction = ''] = quantity.replace(',', '.').split('.');
  const amount = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
  const [dimension, scale] = units[unit];
  return amount > 0 && count > 0 ? `${dimension}:${amount * scale}:${count}` : null;
}

function parsedPack(match: RegExpMatchArray | null) {
  return match ? packKey(match[2], match[3].toLowerCase() as keyof typeof units, Number(match[1] ?? 1)) : null;
}

function catalogPack(sku: CatalogSkuRecord) {
  if (sku.packUnit && sku.packQuantity !== undefined) {
    const quantity = PackQuantitySchema.safeParse(sku.packQuantity);
    return quantity.success ? packKey(quantity.data, sku.packUnit, sku.packCount ?? 1) : null;
  }
  return parsedPack(sku.packSizeLabel?.trim().match(exactPackPattern) ?? null);
}

function capturedPromotions(sku: CatalogSkuRecord): readonly ShelfPromotion[] {
  if (sku.promotions) return sku.promotions;
  if (sku.promoPriceCents == null) return [];
  return [{
    kind: sku.promoCondition ? 'LOYALTY' : 'UNCONDITIONAL',
    priceCents: sku.promoPriceCents,
    conditionText: sku.promoCondition,
  }];
}

export function compareShelfBayDeterministically(
  observed: readonly ObservedShelfTag[],
  catalog: readonly CatalogSkuRecord[],
  coverage: ShelfCoverage = 'FULL_BAY',
): {
  findings: ShelfDiffFinding[];
  reviewStatus: 'REVIEW_REQUIRED' | 'CLEAR';
  errorCount: number;
} {
  const findings: ShelfDiffFinding[] = [];
  const seenSkuIds = new Set<string>();
  const candidates = catalog.map((sku) => ({
    sku, pack: catalogPack(sku),
    name: normalizeShelfText(sku.productName.replace(trailingPackPattern, '')),
  }));
  const byEan = new Map(candidates.filter(({ sku }) => isValidEan13(sku.ean13)).map((entry) => [entry.sku.ean13, entry]));

  for (const [ordinal, tag] of observed.entries()) {
    if (tag.observationStatus === 'NOT_OBSERVED') continue;
    const trustedEan = tag.ean13 && isValidEan13(tag.ean13) ? tag.ean13 : null;
    const barcode = trustedEan ? byEan.get(trustedEan) : undefined;
    const explicitPack = parsedPack(tag.packSizeLabel?.trim().match(exactPackPattern) ?? null);
    const labelPack = parsedPack(tag.detectedLabel.match(trailingPackPattern));
    const pack = explicitPack ?? labelPack;
    const name = normalizeShelfText(tag.detectedLabel.replace(trailingPackPattern, ''));
    const nameMatches = trustedEan || !name || !pack ? []
      : candidates.filter((entry) => entry.name === name && entry.pack === pack);
    const matched = barcode ?? (nameMatches.length === 1 ? nameMatches[0] : undefined);
    const packConflict = (Boolean(tag.packSizeLabel?.trim()) && explicitPack === null)
      || (explicitPack !== null && labelPack !== null && explicitPack !== labelPack)
      || (barcode !== undefined && pack !== null && pack !== barcode.pack);
    const sku = matched?.sku;
    if (sku) seenSkuIds.add(sku.id);
    const addFinding = (issueType: ShelfDiffFinding['issueType'], expectedPriceCents: number | null, reason: string) => {
      findings.push({
        skuId: sku?.id ?? null, ean13: sku?.ean13 ?? tag.ean13, observationOrdinal: ordinal,
        detectedLabel: tag.detectedLabel, issueType, shelfPriceCents: tag.shelfPriceCents, expectedPriceCents,
        priceVarianceCents: expectedPriceCents === null || tag.shelfPriceCents === null || issueType === 'AMBIGUOUS_MATCH'
          ? null : tag.shelfPriceCents - expectedPriceCents,
        requiresReview: issueType !== 'OK', reason,
      });
    };

    if (!sku || packConflict || tag.observationStatus === 'UNCERTAIN') {
      addFinding('AMBIGUOUS_MATCH', sku?.expectedPriceCents ?? null,
        packConflict ? 'The visible pack size is unreadable or contradicts the product match.' : 'A trusted barcode or an unambiguous product name and exact pack size are required.');
      continue;
    }

    const price = compareShelfPrice({
      baseCents: sku.expectedPriceCents, promotions: capturedPromotions(sku),
      shelfCents: tag.shelfPriceCents, promoTag: tag.promoTagPresent, promoText: tag.promoText,
    });
    const lowFacings = tag.facings != null && tag.facings < sku.minFacings;
    if (price.issue !== 'OK' || !lowFacings) addFinding(price.issue, price.expectedCents, price.reason);
    if (lowFacings) {
      addFinding('LOW_FACINGS', null, `Observed ${tag.facings} facings. Bay minimum is ${sku.minFacings}.`);
    }
  }

  if (coverage === 'FULL_BAY') {
    for (const sku of catalog) {
      if (seenSkuIds.has(sku.id)) continue;
      findings.push({
        skuId: sku.id, ean13: sku.ean13, observationOrdinal: null, detectedLabel: sku.productName,
        issueType: 'NOT_OBSERVED', shelfPriceCents: null, expectedPriceCents: sku.expectedPriceCents,
        priceVarianceCents: null, requiresReview: true, reason: 'SKU was not observed. Confirm whether a stock check is needed.',
      });
    }
  }

  const errorCount = findings.filter(({ requiresReview }) => requiresReview).length;
  return { findings, reviewStatus: errorCount > 0 ? 'REVIEW_REQUIRED' : 'CLEAR', errorCount };
}
