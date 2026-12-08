import type { Field, LabelPhoto, Section } from "./review"

export type Establishment = { id: string; code: string; name: string; timeZone: string; archivedAt?: string }
export type Supplier = { id: string; name: string; code: string; archivedAt?: string }
export type SupplierProduct = { id: string; name: string; supplierRef: string; archivedAt?: string }
export type DeliveryLine = {
  id: string; lotCode: string; supplierProduct: SupplierProduct
  delivery: { receivedAt: string; deliveryRef: string; supplier: Supplier; establishment: Establishment }
}
export type Delivery = DeliveryLine['delivery'] & {
  id: string; lines: (Pick<DeliveryLine, 'id' | 'lotCode' | 'supplierProduct'> & {
    scans: { id: string; extractionStatus: string }[];
  })[];
}
export type Sections = Partial<Record<Field, string | null>>
export type Revision = {
  id: string; number: number; version: number; status: string; signedAt?: string
  correctedSections: Sections; dateWording?: string; dateKind: string; dateReason?: string; reason?: string; createdAt: string
}
export type Evidence = {
  id: string; substanceFr: string; section: Section; sourceField: Field
  originalQuote: string; startOffset?: number; basis: string; decision: string; caveat?: string; reason?: string
}
export type Scan = {
  id: string; assetId?: string; photos?: LabelPhoto[] | null; deliveryLine: DeliveryLine
  extractionStatus: string; rawSections: Sections
  dateWording?: string; revisions?: Pick<Revision, "id" | "number" | "status" | "version">[]
}
export type ScanDetail = { scan: Scan; currentRevision: Revision | null; evidence: Evidence[]; activeSignedRevisionId?: string }
export type List<T> = { items: T[]; nextCursor: string | null }
export type Affected = {
  labelRevision: { id: string; scanId: string; number: number; status: string }
  affectedDishRevisions: { id: string; number: number; dishId: string; status: string; dish: { name: string }; ingredients: { ingredientName: string }[] }[]
}

export const sections = {
  INGREDIENT: "Ingrédients", PRECAUTIONARY: "Mention de précaution", OTHER: "Autre mention",
}
export const labelStates: Record<string, string> = {
  QUEUED: "En attente", RUNNING: "Lecture en cours", COMPLETE: "Lecture terminée", FAILED: "Lecture en échec",
  DRAFT: "À vérifier", SIGNED: "Révision signée", REVIEW_REQUIRED: "Révision à revoir", PUBLISHED: "Publiée",
}
