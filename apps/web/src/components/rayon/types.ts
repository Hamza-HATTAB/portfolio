import type { CatalogSkuRecord, ShelfCoverage } from "@portfolio/contracts"

import { statusLabelsFr } from "@/lib/presentation-fr"

export type Store = { id: string; code: string; name: string; timeZone: string }
export type Bay = { id: string; storeId: string; code: string; name: string; store?: Store }
export type Sku = { id: string; ean13: string; productName: string; packQuantity?: string; packUnit?: string; packCount?: number }
export type Promotion = { id: string; skuId: string; priceCents: number; kind: string; conditionText?: string; startsAt: string; endsAt: string }
export type Observation = {
  id: string; rawText: string; ean13?: string; packText?: string; shelfCents?: number | null; promoText?: string
  ordinal: number; box?: { x: number; y: number; w: number; h: number } | null
}
export type Finding = {
  id: string; observationId?: string | null; skuId?: string | null; issue: string; expectedCents?: number | null
  actualCents?: number | null; reason: string; decision?: string | null; decisionReason?: string
}
export type Audit = {
  source?: string; failureCode?: string; hasOperationEvents?: boolean
  id: string; bayCode: string; bayId: string | null; assetId?: string | null; createdAt: string; capturedAt?: string | null
  coverage?: ShelfCoverage; extractionStatus: string; reviewStatus: string; bay?: Bay | null; version: number
  observations?: Observation[]; findings?: Finding[]; comparisonSnapshot?: { catalog: CatalogSkuRecord[] }
}
export type Task = {
  id: string; shelfAuditId: string; kind: string; status: string; ean13?: string; detectedLabel: string
  storeId: string; bayId: string; assigneeId?: string; assignee?: { displayName: string }; store?: { code: string }; bay?: { code: string }
  expectedPriceCents?: number; shelfPriceCents?: number; createdAt: string; resolvedAt?: string; resolution?: string
}

export const actions: Record<string, string> = {
  RESTOCK: "Réapprovisionner", CHECK_STOCK: "Vérifier le stock", FIX_PRICE: "Corriger le prix", FIX_PROMO: "Corriger la promotion",
}
export const outcomes: Record<string, string> = {
  OPEN: "À traiter", ASSIGNED: "Attribuée", DONE: "Terminée", DISMISSED: "Écartée",
  CONFIRMED: "Confirmée", QUEUED: "En attente", RUNNING: "Lecture en cours", COMPLETE: "Lecture terminée",
  FAILED: "Échec de la lecture", REVIEW_REQUIRED: "À vérifier", REVIEWED: "Revue terminée", PENDING: "En attente",
  ...statusLabelsFr, NO_FINDINGS: statusLabelsFr.CLEAR, UNAVAILABLE: "Revue indisponible", LEGACY: "Archive",
}
export const findingLabels: Record<string, string> = {
  LOW_FACINGS: "Produits de face insuffisants", NOT_OBSERVED: "Produit non observé", PRICE_MISMATCH: "Écart de prix",
  PROMO_MISMATCH: "Écart de promotion", UNKNOWN_SKU: "Produit non identifié", UNRESOLVED: "Étiquette à vérifier",
  UNREADABLE_TAG: "Étiquette illisible", PACK_MISMATCH: "Format incohérent",
}
export const findingAction: Record<string, string> = {
  LOW_FACINGS: "RESTOCK", NOT_OBSERVED: "CHECK_STOCK", PRICE_MISMATCH: "FIX_PRICE", PROMO_MISMATCH: "FIX_PROMO",
}
