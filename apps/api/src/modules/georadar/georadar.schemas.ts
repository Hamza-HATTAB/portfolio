import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const wellFormed = (value: string) => !/[\u0000\uD800-\uDFFF]/u.test(value);
export const geoId = z.string().min(1).max(128).refine(wellFormed);
const label = z.string().trim().min(2).max(120).refine(wellFormed);
const promptText = z.string().trim().min(5).max(300).refine(wellFormed);
const aliases = z.array(label).max(30).default([]);

export const brandInputSchema = z.object({
  name: label,
  homeUrl: z.string().trim().min(1).max(4096).refine(wellFormed),
  aliases,
  verticalFr: z.string().trim().max(120).refine(wellFormed).default(''),
}).strict();
export const brandUpdateSchema = brandInputSchema.partial().refine(
  (value) => Object.keys(value).length > 0, 'At least one brand field is required',
);
export const competitorsSchema = z.object({ competitorBrandIds: z.array(geoId).max(20) }).strict()
  .refine(({ competitorBrandIds }) => new Set(competitorBrandIds).size === competitorBrandIds.length,
    'Competitor brands must be distinct');

export const promptSetInputSchema = z.object({ name: label }).strict();
const storedPrompt = z.object({ id: geoId, text: promptText }).strict();
export const storedPromptsSchema = z.array(storedPrompt).min(1).max(10);
export type StoredPrompt = z.infer<typeof storedPrompt>;
export const revisionInputSchema = z.object({
  prompts: z.array(z.union([promptText, storedPrompt.partial({ id: true })])).min(1).max(10),
}).strict().superRefine(({ prompts }, context) => {
  const seenText = new Set<string>();
  const seenIds = new Set<string>();
  prompts.forEach((prompt, index) => {
    const text = typeof prompt === 'string' ? prompt : prompt.text;
    const id = typeof prompt === 'string' ? undefined : prompt.id;
    if (seenText.has(text) || (id && seenIds.has(id))) {
      context.addIssue({ code: 'custom', path: ['prompts', index], message: 'Prompts must be distinct' });
    }
    seenText.add(text);
    if (id) seenIds.add(id);
  });
});

export function assignPromptIds(input: z.infer<typeof revisionInputSchema>, previous: StoredPrompt[]) {
  const ids = new Map(previous.map((prompt) => [prompt.text, prompt.id]));
  return input.prompts.map((prompt) => {
    const text = typeof prompt === 'string' ? prompt : prompt.text;
    const explicit = typeof prompt === 'string' ? undefined : prompt.id;
    return { text, id: explicit ?? ids.get(text) ?? randomUUID() };
  });
}

export const scanInputSchema = z.object({ promptRevisionId: geoId, source: z.enum(['LIVE', 'REPLAY']).optional() }).strict();
export const scanJobInputSchema = scanInputSchema.extend({ brandId: geoId }).strict();

const comparisonBrand = z.object({
  id: geoId, name: z.string(), canonicalHost: z.string(), homeUrl: z.string(),
  verticalFr: z.string(), aliases: z.array(z.string()),
});
export const comparisonSnapshotSchema = z.object({
  primary: comparisonBrand,
  competitors: z.array(comparisonBrand),
  requestedModel: z.string().optional(),
});
