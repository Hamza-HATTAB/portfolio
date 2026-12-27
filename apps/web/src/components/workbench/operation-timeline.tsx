"use client"

import { useState } from "react"
import { useOperationEvents } from "@/hooks/use-operation-events"
import { formatDate } from "@/lib/api"
import { Status } from "./controls"

const stages: Record<string, string> = {
  queued: "Demande enregistrée",
  started: "Prise en charge par le worker",
  geo_replay_stored: "Réponses et citations du rejeu enregistrées",
  shelf_compared: "Observations comparées au catalogue",
  label_transcribed: "Transcription et preuves enregistrées",
  completed: "Traitement terminé",
  partial: "Traitement partiel",
  failed: "Traitement en échec",
  cancelled: "Traitement annulé",
}

export function OperationTimeline({ path, active, refresh }: { path: string; active: boolean; refresh: () => void }) {
  const [expanded, setExpanded] = useState(active)
  const { events, reconnecting } = useOperationEvents(path, active || expanded, active, refresh)
  return <details className="operation-timeline" open={expanded} onToggle={event => {
    setExpanded(event.currentTarget.open)
  }}>
    <summary>Journal du traitement</summary>
    {reconnecting && <p role="status">{active ? "Flux interrompu · vérification de l’état en cours" : "Journal indisponible"}</p>}
    {!events.length && !reconnecting && <p>Aucune étape reçue.</p>}
    <ol aria-label="Étapes enregistrées">{events.map(event => {
      const phase = event.type === "progress" && typeof event.payload.stage === "string" ? event.payload.stage : event.type
      const label = event.payload.status === "PARTIAL" ? stages.partial : stages[phase] ?? "Étape enregistrée"
      return <li key={event.seq} data-stage={event.type}>
        <span className="sampled">{String(event.seq).padStart(2, "0")}</span>
        <Status tone={event.type === "failed" ? "warning" : event.type === "queued" ? "pending" : "ok"}>{label}</Status>
        {event.createdAt && <time dateTime={event.createdAt}>{formatDate(event.createdAt, "Europe/Paris", true)}</time>}
        {(event.payload.reviewRequired === true || event.payload.reviewStatus === "REVIEW_REQUIRED") && <small>Vérification humaine requise</small>}
      </li>
    })}</ol>
  </details>
}
