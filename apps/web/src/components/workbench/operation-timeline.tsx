"use client"

import { Summary } from "@/components/workbench/form-controls"
import { useEffect, useRef, useState } from "react"
import { useOperationEvents } from "@/hooks/use-operation-events"
import { notifyOperationChange } from "@/lib/operation-telemetry"
import { formatErrorCode } from "@/lib/presentation-fr"
import { formatDate } from "@/lib/api"
import { Status } from "./controls"

const stages: Record<string, string> = {
  queued: "Demande enregistrée",
  started: "Prise en charge par le service de traitement",
  geo_replay_stored: "Réponses et citations du rejeu enregistrées",
  shelf_compared: "Observations comparées au catalogue",
  label_transcribed: "Transcription et preuves enregistrées",
  completed: "Traitement terminé",
  partial: "Traitement partiel",
  failed: "Traitement en échec",
  cancelled: "Traitement annulé",
}

export function OperationTimeline({ wid, path, active, hasOperationEvents, refresh }: {
  wid: string; path: string; active: boolean; hasOperationEvents?: boolean; refresh: () => void
}) {
  const [expanded, setExpanded] = useState(active)
  const archived = !active && hasOperationEvents === false
  const { events, reconnecting } = useOperationEvents(path, !archived && (active || expanded), active, refresh)
  const wasActive = useRef(active)
  useEffect(() => {
    if (wasActive.current && !active) notifyOperationChange(wid)
    wasActive.current = active
  }, [active, wid])
  if (archived) return <p className="operation-timeline">Journal d’exécution archivé · scénario pré-calculé.</p>
  return <details className="operation-timeline" open={expanded} onToggle={event => {
    setExpanded(event.currentTarget.open)
  }}>
    <Summary>Journal du traitement</Summary>
    {reconnecting && <p role="status">{active ? "Flux interrompu · vérification de l’état en cours" : "Journal indisponible"}</p>}
    {!events.length && !reconnecting && <p>Aucune étape reçue.</p>}
    <ol aria-label="Étapes enregistrées">{events.map(event => {
      const phase = event.type === "progress" && typeof event.payload.stage === "string" ? event.payload.stage : event.type
      const label = event.payload.status === "PARTIAL" ? stages.partial : stages[phase] ?? "Étape enregistrée"
      return <li key={event.seq} data-stage={event.type}>
        <span className="sampled">{String(event.seq).padStart(2, "0")}</span>
        <Status tone={event.type === "failed" ? "warning" : event.type === "queued" ? "pending" : "ok"}>{label}</Status>
        {typeof event.payload.failureCode === "string" && <small>{formatErrorCode(event.payload.failureCode)}</small>}
        {event.createdAt && <time dateTime={event.createdAt}>{formatDate(event.createdAt, "Europe/Paris", true)}</time>}
        {(event.payload.reviewRequired === true || event.payload.reviewStatus === "REVIEW_REQUIRED") && <small>Vérification humaine requise</small>}
      </li>
    })}</ol>
  </details>
}
