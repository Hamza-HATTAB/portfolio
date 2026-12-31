import type { GeoFieldEvidence, computeMentionMetrics } from "@portfolio/contracts"

export type Brand = {
  id: string; name: string; homeUrl: string; canonicalHost: string; aliases: string[]; verticalFr: string
  archivedAt?: string | null; competitors?: { competitorBrandId: string; competitorBrand: Brand }[]
}
export type PromptSet = { id: string; name: string; archivedAt?: string | null; revisions: Revision[] }
export type Revision = { id: string; number: number; prompts: { id: string; text: string }[] }
export type Metrics = ReturnType<typeof computeMentionMetrics> & { brandId: string }
export type Comparison = { primary: Brand; competitors: Brand[]; requestedModel?: string }
export type Run = {
  id: string; brandId: string; createdAt: string; status: string; source: string; failureCode?: string; hasOperationEvents?: boolean
  comparisonSnapshot?: Comparison | null; metrics?: Metrics[] | null; pages?: Page[]
}
export type Series = { promptRevisionId: string; comparisonSnapshot: Comparison; points: Point[] }
export type Point = { scanId: string; createdAt: string; status: string; metrics: Metrics[] }
export type Citation = { id: string; title?: string; url: string; answerStart?: number; answerEnd?: number }
export type Sample = {
  id: string; promptFr: string; promptText?: string; status: string; answerText?: string; errorCode?: string
  sampledAt: string; model: string; costMicroEur: string | null; groundingStatus: string
  citations: Citation[]; citedUrls: string[]
  brandMatches: { brandId: string; mentioned: boolean; matchedAlias?: string; answerStart?: number; answerEnd?: number }[]
}
export type Page = {
  id: string; requestedUrl: string; finalUrl?: string; fetchStatus: string; existingJsonLd: unknown
  facts?: { url?: string; h1?: string; title?: string; metaDescription?: string }
}
export type Patch = {
  status: string; exportable: boolean; errors?: string[]; inputHash?: string
  operations?: { op: string; path: string; value: unknown; evidenceIds: string[] }[]
  evidenceMap?: Record<string, GeoFieldEvidence>
}

export const runLabels: Record<string, string> = {
  QUEUED: "En attente", RUNNING: "Analyse en cours", COMPLETE: "Analyse terminée", FAILED: "Analyse en échec",
  PARTIAL: "Analyse partielle", CANCELLED: "Analyse annulée",
}
export const sampleLabels: Record<string, string> = {
  OK: "Réponse sourcée", ok: "Réponse archivée", UNGROUNDED: "Réponse sans source", QUOTA: "Quota fournisseur atteint",
  UNAVAILABLE: "Fournisseur indisponible", INVALID_RESPONSE: "Réponse invalide", SKIPPED_BUDGET: "Budget atteint",
  provider_error: "Erreur fournisseur",
}
