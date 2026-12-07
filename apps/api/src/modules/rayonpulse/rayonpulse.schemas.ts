import { isValidEan13, PackCountSchema, PackQuantitySchema, PackUnitSchema, ShelfCoverageSchema } from '@portfolio/contracts';
import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
const id = text(200);
const stamp = z.string().datetime({ offset: true }).refine((value) => Number.isFinite(Date.parse(value)));
const cents = z.number().int().min(1).max(2_147_483_647);
const codeAndName = { code: text(80), name: text(200) };
const interval = { validFrom: stamp, validTo: stamp.nullable().optional() };

function orderedInterval({ validFrom, validTo }: { validFrom: string; validTo?: string | null }) {
  return !validTo || Date.parse(validFrom) < Date.parse(validTo);
}

export const storeSchema = z.object({
  ...codeAndName,
  timeZone: text(120).refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      // A named zone preserves offset changes throughout the year.
      return !/^[+-]/.test(timeZone);
    } catch {
      return false;
    }
  }, 'Use a named IANA time zone'),
}).strict();

export const baySchema = z.object(codeAndName).strict();

export const skuSchema = z.object({
  ean13: z.string().refine(isValidEan13, 'EAN-13 must have a valid check digit'),
  productName: text(300),
  packQuantity: PackQuantitySchema,
  packUnit: PackUnitSchema,
  packCount: PackCountSchema.default(1),
}).strict();

export const priceSchema = z.object({ skuId: id, baseCents: cents, ...interval }).strict()
  .refine(orderedInterval, 'validTo must follow validFrom');

export const assortmentSchema = z.object({
  items: z.array(z.object({ skuId: id, minFacings: PackCountSchema, ...interval }).strict()
    .refine(orderedInterval, 'validTo must follow validFrom')).min(1).max(500)
    .refine((items) => new Set(items.map(({ skuId, validFrom }) => JSON.stringify([skuId, Date.parse(validFrom)]))).size === items.length,
      'Each SKU and interval start must be unique in the request'),
}).strict();

export const promotionSchema = z.object({
  skuId: id, kind: z.enum(['UNCONDITIONAL', 'LOYALTY']), priceCents: cents,
  conditionText: text(300).nullable().optional(),
  startsAt: stamp, endsAt: stamp,
}).strict().refine(({ startsAt, endsAt }) => Date.parse(startsAt) < Date.parse(endsAt), 'endsAt must follow startsAt');

export const captureSchema = z.object({ assetId: id, capturedAt: stamp, coverage: ShelfCoverageSchema }).strict();

export const taskKindSchema = z.enum(['RESTOCK', 'CHECK_STOCK', 'FIX_PRICE', 'FIX_PROMO']);

export const reviewSchema = z.object({
  decisions: z.array(z.object({
    findingId: id,
    outcome: z.enum(['CONFIRMED', 'DISMISSED']),
    action: taskKindSchema.optional(),
    reason: text(1000).optional(),
  }).strict()).min(1).max(2500),
}).strict();

export const taskPatchSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('OPEN'), assigneeId: z.null().optional() }).strict(),
  z.object({ status: z.literal('ASSIGNED'), assigneeId: id }).strict(),
  z.object({ status: z.literal('DONE'), resolution: text(1000) }).strict(),
  z.object({ status: z.literal('DISMISSED'), resolution: text(1000) }).strict(),
]);

export const exportSchema = z.object({ format: z.enum(['csv', 'json']) }).strict();
