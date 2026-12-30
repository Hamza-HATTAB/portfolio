"use client"

import { useEffect } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { formatDate, workspaceApi } from "@/lib/api"
import { demoWorkspace } from "@/lib/demo-scenarios"
import { KpiStrip } from "../workbench/kpi-strip"
import { SourceBadge } from "../workbench/source-badge"
import { Status } from "../workbench/controls"
import { SystemInspector } from "./system-inspector"

type Telemetry = {
  checkedAt: string
  pendingOutbox: number
  auditEvents: number
  workerHeartbeat: string | null
  spendBucket: { period: string; reservedMicroEur: string; settledMicroEur: string } | null
  recentOperations: { operationId: string; seq: number; product: string; source: string; type: string; createdAt: string }[]
}

export function ArchitectureStrip() {
  const { data, error, status, refresh } = useApiResource<Telemetry>(`${workspaceApi(demoWorkspace)}/overview/telemetry`)
  const needsSession = status === 401 || status === 403
  useEffect(() => {
    if (needsSession) return
    const timer = setInterval(() => { if (!document.hidden) refresh() }, 15_000)
    return () => clearInterval(timer)
  }, [refresh, needsSession])

  const heartbeatAge = data?.workerHeartbeat ? Date.parse(data.checkedAt) - Date.parse(data.workerHeartbeat) : Infinity
  const worker = heartbeatAge <= 20_000 ? "Actif" : heartbeatAge < 35_000 ? "Signal ancien" : "Indisponible"
  const spend = data?.spendBucket
  const products: Record<string, string> = { geo: "GeoRadar", rayon: "RayonPulse", allergen: "AllergenScan" }
  const eventLabels: Record<string, string> = {
    queued: "En file",
    started: "Démarré",
    progress: "En cours",
    completed: "Terminé",
    reviewed: "Revu",
    failed: "Échoué",
    cancelled: "Annulé",
    partial: "Partiel",
  }
  return <section id="architecture" className="architecture-strip" aria-labelledby="arch-heading">
    <header>
      <h2 id="arch-heading">Télémétrie de l’architecture</h2>
      <Status tone={data ? "ok" : error ? "warning" : "pending"}>
        {data ? "Mesures observées" : needsSession ? "Session de démo requise" : error ? "Télémétrie indisponible" : "Vérification…"}
      </Status>
    </header>
    <KpiStrip label="État des services" metrics={[
      { label: "API / PostgreSQL", value: data ? "Vérifiés" : "—" },
      { label: "Worker", value: data ? <span title={data.workerHeartbeat ?? "Aucun signal"}>{worker}</span> : "—" },
      { label: "En attente", value: data?.pendingOutbox ?? "—" },
      { label: "Journalisés", value: data?.auditEvents ?? "—" },
      { label: "Réglé", value: spend ? `${spend.settledMicroEur} µ€` : "—" },
    ]} />
    <div className="architecture-meta">
      {data?.checkedAt && <time dateTime={data.checkedAt}>Vérifié le {formatDate(data.checkedAt, "Europe/Paris", true)}</time>}
      {spend && <span>{spend.period} · {spend.reservedMicroEur} µ€ réservés</span>}
      {!needsSession && <button type="button" className="text-button" onClick={refresh}>Actualiser</button>}
    </div>
    {!!data?.recentOperations.length && <ul className="architecture-events" aria-label="Dernières opérations enregistrées">
      {data.recentOperations.slice(0, 3).map(item => <li key={`${item.operationId}:${item.seq}`}>
        <SourceBadge source={item.source} /><span>{products[item.product] ?? item.product} · {eventLabels[item.type] ?? item.type}</span>
        <time dateTime={item.createdAt}>{formatDate(item.createdAt, "Europe/Paris", true)}</time>
      </li>)}
    </ul>}
    <SystemInspector />
  </section>
}
