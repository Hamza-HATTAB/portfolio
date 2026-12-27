export function SourceBadge({ source }: { source?: string | null }) {
  const replay = source === "REPLAY"
  const live = source === "LIVE"
  const fallback = source === "FALLBACK"
  return <span className="source-badge" data-source={replay || live || fallback ? source : "UNKNOWN"}
    title={replay ? "Données de démonstration rejouées" : live ? "Données d’une opération en direct" : fallback ? "Données issues d’une méthode de secours" : "Provenance non établie"}>
    {replay ? "REPLAY" : live ? "LIVE" : fallback ? "Extraction de secours" : "Source inconnue"}
  </span>
}
