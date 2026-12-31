import { EU_ALLERGEN_CATEGORIES, parseLabelDateFr } from '@portfolio/contracts';
import { z } from 'zod';

const rawText = (max: number) => z.string().max(max).refine((value) => !value.includes('\0'));
const text = (max: number) => z.string().trim().min(1).max(max).refine((value) => !value.includes('\0'));
const id = text(200);
const reason = text(1000);
const timestamp = z.string().datetime({ offset: true }).refine((value) =>
  Number.isFinite(Date.parse(value)) && parseLabelDateFr(`DDM ${value.slice(0, 10)}`).datePrecision === 'DAY',
  'Use a real calendar date and timezone offset',
);
const timeZone = text(120).refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return !/^[+-]/.test(value);
  } catch {
    return false;
  }
}, 'Use a named IANA time zone');
const codeAndName = { code: text(80), name: text(200) };
const archive = { archived: z.boolean() };
const hasChanges = (value: object) => Object.keys(value).length > 0;

export const establishmentSchema = z.object({ ...codeAndName, timeZone }).strict();
export const establishmentPatchSchema = establishmentSchema.extend(archive).partial().refine(hasChanges);
export const supplierSchema = z.object(codeAndName).strict();
export const supplierPatchSchema = supplierSchema.extend(archive).partial().refine(hasChanges);
export const productSchema = z.object({ supplierRef: text(120), name: text(200) }).strict();
export const productPatchSchema = productSchema.extend(archive).partial().refine(hasChanges);

const quantity = z.union([z.string(), z.number()]).transform(String).refine((value) =>
  /^\d{1,12}(?:\.\d{1,6})?$/.test(value) && Number(value) > 0, 'Use a positive quantity with at most six decimal places',
);
export const deliverySchema = z.object({
  supplierId: id, deliveryRef: text(120), receivedAt: timestamp,
  lines: z.array(z.object({
    supplierProductId: id, lotCode: text(120), quantity: quantity.optional(), unit: text(40).optional(),
  }).strict()).min(1).max(200),
}).strict();

export const deliveryQuerySchema = z.object({ cursor: id.optional(), establishmentId: id.optional() }).strict();
export const labelPhotosSchema = z.array(z.object({
  assetId: id,
  kind: z.enum(['INGREDIENT', 'PRECAUTIONARY', 'LOT', 'DATE']),
  orientation: z.number().int().min(1).max(8).nullable(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  region: z.object({
    x: z.number().min(0).max(1), y: z.number().min(0).max(1),
    w: z.number().positive().max(1), h: z.number().positive().max(1),
  }).strict().refine(({ x, y, w, h }) => x + w <= 1 && y + h <= 1),
}).strict()).min(1).max(4).refine((photos) =>
  new Set(photos.map(({ kind }) => kind)).size === photos.length
  && new Set(photos.map(({ assetId }) => assetId)).size === photos.length,
);
export const scanSchema = z.object({ assetId: id, photos: labelPhotosSchema.optional() }).strict()
  .refine(({ assetId, photos }) => !photos || photos[0].assetId === assetId);
export const scanQuerySchema = z.object({
  establishmentId: id.optional(),
  supplierId: id.optional(),
  lotCode: text(120).optional(),
  status: z.enum(['QUEUED', 'RUNNING', 'COMPLETE', 'FAILED']).optional(),
  from: timestamp.optional(),
  to: timestamp.optional(),
  cursor: id.optional(),
}).strict().refine(({ from, to }) => !from || !to || Date.parse(from) <= Date.parse(to), 'from must be on or before to');

export const sectionsSchema = z.object({
  ingredientsTextFr: rawText(6000).nullish(),
  precautionaryTextFr: rawText(6000).nullish(),
  otherTextFr: rawText(6000).nullish(),
}).strict();

export const visionLabelSchema = sectionsSchema.extend({
  productName: rawText(300).nullish(),
  dateWording: rawText(500).nullish(),
});

export const correctionSchema = z.object({
  correctedSections: sectionsSchema,
  dateWording: rawText(500).nullable().optional(),
  reason,
  baseRevision: z.object({ id, version: z.number().int().positive() }).strict().nullable().optional(),
}).strict();

export const signSchema = z.object({
  decisions: z.array(z.object({
    evidenceId: id,
    decision: z.enum(['CONFIRMED', 'DISMISSED', 'UNRESOLVED']),
    reason: reason.optional(),
  }).strict()).max(2500),
  dateDecision: z.enum(['ACCEPTED', 'UNRESOLVED', 'NOT_APPLICABLE']),
  reason: reason.optional(),
}).strict();

export const dishSchema = z.object({ name: text(200), category: text(120) }).strict();
export const dishRevisionSchema = z.object({
  ingredients: z.array(z.object({ name: text(200), labelRevisionId: id }).strict()).min(1).max(200),
  recipeCompleteness: z.enum(['COMPLETE', 'PARTIAL']),
}).strict().refine(({ ingredients }) => new Set(ingredients.map(({ labelRevisionId }) => labelRevisionId)).size === ingredients.length,
  'Each labelRevisionId must be unique');

const matrixSnapshotSchema = z.object({ asOf: timestamp.optional(), category: text(120).optional() }).strict();
export const matrixExportSchema = matrixSnapshotSchema.extend({ locale: z.literal('fr').optional() });
export const matrixQuerySchema = matrixSnapshotSchema.extend({ cursor: text(1000).optional() });

export const dishEvidenceQuerySchema = z.object({ category: z.enum(EU_ALLERGEN_CATEGORIES) }).strict();
