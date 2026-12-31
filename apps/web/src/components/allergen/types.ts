import type { EuAllergen } from "@portfolio/contracts"

export type Establishment = { id: string; code: string; name: string; timeZone: string; archivedAt?: string }
export type Supplier = { id: string; name: string; code: string; archivedAt?: string }
export type SupplierProduct = { id: string; name: string; supplierRef: string; archivedAt?: string }
export type DeliveryLine = {
  id: string; lotCode: string; supplierProduct: SupplierProduct
  delivery: { receivedAt: string; deliveryRef: string; supplier: Supplier; establishment: Establishment }
}
export type Sections = { ingredientsTextFr?: string | null; precautionaryTextFr?: string | null; otherTextFr?: string | null }
export type Revision = {
  id: string; number: number; version: number; status: string; signedAt?: string; signedById?: string
  supersedesId?: string; correctedSections: Sections; dateWording?: string; dateKind: string; dateValue?: string
  dateDecision: string; datePrecision: string; reason?: string; createdAt: string
}
export type Evidence = {
  id: string; category: EuAllergen; substanceFr: string; section: string; sourceField: keyof Sections
  originalQuote: string; startOffset?: number; endOffset?: number; basis: string; decision: string; caveat?: string
}
export type PhotoRegion = { x: number; y: number; w: number; h: number }
export type LabelPhoto = { assetId: string; kind: string; region: PhotoRegion }
export type Scan = {
  source?: string; photos?: LabelPhoto[]
  id: string; assetId?: string; sha256?: string; establishmentId: string; deliveryLine: DeliveryLine
  extractionStatus: string; failureCode?: string; productName?: string; rawSections: Sections
  dateWording?: string; createdAt: string; revisions?: Pick<Revision, "id" | "number" | "status" | "version">[]
}
export type RevisionDetail = Revision & { signer?: { displayName: string }; evidence: Evidence[] }
export type ScanDetail = { scan: Scan; currentRevision: Revision | null; evidence: Evidence[]; activeSignedRevisionId?: string; hasOperationEvents?: boolean }
export type List<T> = { items: T[]; nextCursor: string | null }
export type Cell = {
  category: EuAllergen; contains: boolean; mayContain: boolean; unresolved: boolean; blankLabel: string | null
  evidenceIds: string[]; specificSubstances: string[]
}
export type Dish = {
  dishId: string; dishName: string; dishCategory: string; dishRevisionId: string; dishRevisionNumber: number
  status: string; recipeCompleteness: string; publishedAt: string | null; cells: Cell[]; evidenceSources?: string[]
}
export type Matrix = List<Dish> & { establishment: Establishment; asOf: string; categories: EuAllergen[] }
export type Affected = {
  labelRevision: { id: string; scanId: string; number: number; status: string }
  affectedDishRevisions: { id: string; number: number; dishId: string; status: string; dish: { name: string }; ingredients: { ingredientName: string }[] }[]
}

export const sections = {
  INGREDIENT: "Ingrédients", PRECAUTIONARY: "Mention de précaution", OTHER: "Autre mention",
}
export const sectionFields = {
  ingredientsTextFr: sections.INGREDIENT, precautionaryTextFr: sections.PRECAUTIONARY, otherTextFr: sections.OTHER,
}
export const labelStates: Record<string, string> = {
  QUEUED: "En attente", RUNNING: "Lecture en cours", COMPLETE: "Lecture terminée", FAILED: "Lecture en échec",
  DRAFT: "À vérifier", SIGNED: "Révision signée", REVIEW_REQUIRED: "Révision à revoir", PUBLISHED: "Publiée",
}
