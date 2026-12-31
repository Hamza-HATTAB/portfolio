import { sourceLabelsFr } from "@/lib/presentation-fr"

export function SourceBadge({ source }: { source?: string | null }) {
  const replay = source === "REPLAY"
  const live = source === "LIVE"
  const fallback = source === "FALLBACK"
  const kind = replay || live || fallback ? source : "UNKNOWN"
  return <span className="source-badge" data-source={kind}
    title={replay ? "Données de démonstration rejouées" : live ? "Données d’une opération en direct" : fallback ? "Données issues d’une méthode de secours" : "Provenance non établie"}>
    {sourceLabelsFr[kind]}
  </span>
}
