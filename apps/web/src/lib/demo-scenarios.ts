import type { Product } from "@/components/workbench/navigation"

export const demoWorkspace = "legacy-demo"
export const scenarios = {
  visibility: { product: "georadar", title: "Visibilité de Maison Valmont", replay: "Rejouer l’analyse Maison Valmont" },
  "shelf-full": { product: "rayonpulse", title: "Audit de la baie A04", replay: "Rejouer la baie entière" },
  "shelf-partial": { product: "rayonpulse", title: "Audit partiel de la baie A04", replay: "Rejouer la vue partielle" },
  brioche: { product: "allergenscan", title: "Étiquette de la brioche", replay: "Rejouer la lecture Brioche" },
} as const satisfies Record<string, { product: Product; title: string; replay: string }>

export type Scenario = keyof typeof scenarios
export type ScenarioManifest = {
  workerHeartbeat: string | null
  scenarios: {
    geo: { brandId: string; scanId: string }
    rayon: { bayId: string; auditId: string; capturedAt: string }
    allergen: { establishmentId: string; scanId: string }
  } | null
}

export function scenarioDestination(wid: string, product: Product, data: NonNullable<ScenarioManifest["scenarios"]>, operationId?: string) {
  const base = `/${product}/w/${encodeURIComponent(wid)}`
  const target = {
    georadar: [`${base}/scans`, data.geo.scanId],
    rayonpulse: [`${base}/audits`, data.rayon.auditId],
    allergenscan: [`${base}/establishments/${encodeURIComponent(data.allergen.establishmentId)}/labels`, data.allergen.scanId],
  }[product]
  return `${target[0]}/${encodeURIComponent(operationId ?? target[1])}`
}
