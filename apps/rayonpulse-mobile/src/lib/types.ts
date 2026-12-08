import type { Region } from "@portfolio/mobile"

export type Store = { id: string; code: string; name: string; timeZone: string }
export type Bay = { id: string; code: string; name: string }
export type Observation = {
  id: string; rawText: string; ean13?: string | null; box?: Region | null
}
export type Finding = {
  id: string; observationId?: string | null; issue: string; expectedCents?: number | null
  actualCents?: number | null; reason: string; decision?: string | null; decisionReason?: string
}
export type Audit = {
  id: string; bayCode: string; assetId?: string | null; createdAt: string; capturedAt?: string | null
  extractionStatus: string; reviewStatus: string; version: number; bay?: { store: { timeZone: string } } | null
  tasks?: Pick<Task, "id" | "kind">[]; observations?: Observation[]; findings?: Finding[]
}
export type Task = {
  id: string; shelfAuditId: string; kind: string; status: string; ean13?: string; detectedLabel: string
  assigneeId?: string; assignee?: { displayName: string }; store?: { code: string }; bay?: { code: string }; resolution?: string
}

export const actions: Record<string, string> = {
  RESTOCK: "Réapprovisionner", CHECK_STOCK: "Vérifier le stock", FIX_PRICE: "Corriger le prix", FIX_PROMO: "Corriger la promotion",
}
export const outcomes: Record<string, string> = {
  OPEN: "À traiter", ASSIGNED: "Attribuée", DONE: "Terminée", DISMISSED: "Écartée",
  CONFIRMED: "Confirmée", QUEUED: "En attente", RUNNING: "Lecture en cours", COMPLETE: "Lecture terminée",
  FAILED: "Échec de la lecture", REVIEW_REQUIRED: "À vérifier", REVIEWED: "Revue terminée", PENDING: "En attente",
  NO_FINDINGS: "Aucun écart relevé", UNAVAILABLE: "Revue indisponible", LEGACY: "Archive",
}
export const findingLabels: Record<string, string> = {
  LOW_FACINGS: "Facings insuffisants", NOT_OBSERVED: "Produit non observé", PRICE_MISMATCH: "Écart de prix",
  PROMO_MISMATCH: "Écart de promotion", UNKNOWN_SKU: "Produit non identifié", UNRESOLVED: "Étiquette à vérifier",
  UNREADABLE_TAG: "Étiquette illisible", PACK_MISMATCH: "Format incohérent",
}
export const findingAction: Record<string, string> = {
  LOW_FACINGS: "RESTOCK", NOT_OBSERVED: "CHECK_STOCK", PRICE_MISMATCH: "FIX_PRICE", PROMO_MISMATCH: "FIX_PROMO",
}
