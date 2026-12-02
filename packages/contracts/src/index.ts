import { z } from 'zod';

// Shared review status for operator-in-the-loop workflows
export const ReviewStatusSchema = z.enum([
  'REVIEW_REQUIRED',
  'HUMAN_CONFIRMED',
  'REJECTED',
]);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

// ============================================================================
// 1. ShieldCache AI — OpenAI-compatible text subset + FinOps request allowance
// ============================================================================
export const ChatMessageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.string().min(1).max(8000),
});

export const ChatCompletionRequestSchema = z.object({
  model: z.string().min(1).default('llama-3.3-70b-versatile'),
  messages: z.array(ChatMessageSchema).min(1).max(20),
  stream: z.boolean().default(false),
  max_tokens: z.number().int().min(1).max(2048).default(512),
  bypassCache: z.boolean().default(false),
});
export type ChatCompletionRequest = z.infer<typeof ChatCompletionRequestSchema>;

export const ShieldCacheAuditEventSchema = z.object({
  requestId: z.string().uuid(),
  cacheHit: z.boolean(),
  piiMatchedTypes: z.array(z.string()),
  latencyMs: z.number().nonnegative(),
  statusCode: z.number().int(),
  remainingAllowance: z.number().int().nonnegative(),
});
export type ShieldCacheAuditEvent = z.infer<typeof ShieldCacheAuditEventSchema>;

// ============================================================================
// 2. GeoRadar FR — AI visibility mention rate + JSON-LD suggestion
// ============================================================================
export const CreateGeoScanSchema = z.object({
  brandName: z.string().min(2).max(100),
  domainUrl: z.string().url(),
  verticalFr: z.string().min(2).max(80),
  promptsFr: z.array(z.string().min(5).max(300)).min(1).max(5),
});
export type CreateGeoScanInput = z.infer<typeof CreateGeoScanSchema>;

export const GeoEngineSampleSchema = z.object({
  engine: z.enum(['gemini', 'mistral', 'groq']),
  model: z.string(),
  groundedSearch: z.boolean(),
  sampledAtIso: z.string(),
  brandMentioned: z.boolean(),
  citedUrls: z.array(z.string().url()),
  status: z.enum(['ok', 'provider_error']),
});
export type GeoEngineSample = z.infer<typeof GeoEngineSampleSchema>;

// ============================================================================
// 3. AllergenScan FR — EU 1169/2011 Annex II + DLC/DDM + Mandatory Review
// ============================================================================
export const EuAllergenEnum = z.enum([
  'GLUTEN',
  'CRUSTACEANS',
  'EGGS',
  'FISH',
  'PEANUTS',
  'SOYBEANS',
  'MILK',
  'NUTS',
  'CELERY',
  'MUSTARD',
  'SESAME',
  'SULPHITES',
  'LUPIN',
  'MOLLUSCS',
]);
export type EuAllergen = z.infer<typeof EuAllergenEnum>;

export const AllergenExtractionSchema = z.object({
  productName: z.string().min(1),
  ingredientsTextFr: z.string().min(1),
  precautionaryTextFr: z.string().nullable(),
  dateType: z.enum(['DLC', 'DDM', 'UNKNOWN']),
  expiryIsoDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});
export type AllergenExtraction = z.infer<typeof AllergenExtractionSchema>;

export const AllergenConfirmSchema = z.object({
  confirmedAllergens: z.array(EuAllergenEnum),
  confirmedDateType: z.enum(['DLC', 'DDM', 'UNKNOWN']),
  confirmedExpiryIsoDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  reviewerInitials: z.string().min(2).max(6),
});
export type AllergenConfirmInput = z.infer<typeof AllergenConfirmSchema>;

// ============================================================================
// 4. RayonPulse AI — Single-bay shelf spot audit (<= 8 SKUs/photo)
// ============================================================================
export const ShelfBayItemExtractionSchema = z.object({
  detectedLabel: z.string().min(1),
  ean13: z.string().regex(/^\d{13}$/).nullable(),
  shelfPriceCents: z.number().int().nonnegative().nullable(),
  observationStatus: z.enum(['OBSERVED', 'NOT_OBSERVED', 'UNCERTAIN']),
});

export const ShelfAuditExtractionSchema = z.object({
  bayCode: z.string().min(1).max(40),
  items: z.array(ShelfBayItemExtractionSchema).min(1).max(8),
});
export type ShelfAuditExtraction = z.infer<typeof ShelfAuditExtractionSchema>;

export const ShelfAuditConfirmSchema = z.object({
  bayCode: z.string().min(1).max(40),
  confirmedSkuIds: z.array(z.string()),
  reviewerInitials: z.string().min(2).max(6),
});
export type ShelfAuditConfirmInput = z.infer<typeof ShelfAuditConfirmSchema>;

export const VisionImageUploadSchema = z.object({
  imageBase64: z.string().min(32).max(5_500_000),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  bayCode: z.string().min(1).max(40).optional(),
});
export type VisionImageUploadInput = z.infer<typeof VisionImageUploadSchema>;

export const UpsertCatalogSkuSchema = z.object({
  ean13: z.string().regex(/^\d{13}$/),
  productName: z.string().min(2).max(120),
  expectedPriceCents: z.number().int().positive(),
  promoPriceCents: z.number().int().positive().nullable().default(null),
  minFacings: z.number().int().min(1).max(50).default(2),
});
export type UpsertCatalogSkuInput = z.infer<typeof UpsertCatalogSkuSchema>;

export const CreateMenuDishSchema = z.object({
  dishName: z.string().min(2).max(100),
  categoryFr: z.string().min(2).max(60),
  linkedScanIds: z.array(z.string().uuid()).min(1).max(20),
});
export type CreateMenuDishInput = z.infer<typeof CreateMenuDishSchema>;

export * from './georadar';
export * from './rayonpulse';
export * from './allergens';
