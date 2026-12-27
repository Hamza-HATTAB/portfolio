"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, formatDate, jsonRequest, workspaceApi } from "@/lib/api"
import { ActionError, useAction } from "./controls"
import type { Product } from "./navigation"
import { useWorkspaceSession, WorkspaceSessionStatus } from "./workspace-session"

type Telemetry = { workerHeartbeat: string | null; pendingOutbox: number; oldestPendingAt?: string; evidenceFiles: number; auditEvents: number }
type Spend = { buckets: { period: string; reservedMicroEur: string; settledMicroEur: string; unknownAttempts: number }[] }
type Scenarios = {
  installed: boolean
  workerHeartbeat: string | null
  scenarios: {
    geo: { brandId: string; scanId: string }
    rayon: { bayId: string; auditId: string; capturedAt: string }
    allergen: { establishmentId: string; scanId: string }
  } | null
}

export function WorkspaceOperations({ wid, product }: { wid: string; product: Product }) {
  const session = useWorkspaceSession()
  const base = workspaceApi(wid)
  const telemetry = useApiResource<Telemetry>(session ? `${base}/overview/telemetry` : undefined)
  const spend = useApiResource<Spend>(session ? `${base}/overview/spend` : undefined)
  const { refresh: refreshTelemetry } = telemetry
  const authenticated = Boolean(session)
  useEffect(() => {
    if (!authenticated) return
    const timer = setInterval(refreshTelemetry, 15_000)
    return () => clearInterval(timer)
  }, [authenticated, refreshTelemetry])
  const bucket = spend.data?.buckets[0]
  return <>
    <WorkspaceSessionStatus wid={wid} />
    {telemetry.data && <details className="work-details">
      <summary>Architecture · Worker {telemetry.data.workerHeartbeat ? "actif" : "indisponible"} · {telemetry.data.pendingOutbox} en attente</summary>
      {telemetry.data.oldestPendingAt && <p>Premier événement en attente · {formatDate(telemetry.data.oldestPendingAt)}</p>}
      <p>{telemetry.data.evidenceFiles} preuves enregistrées · {telemetry.data.auditEvents} événements d’audit</p>
      {bucket && <p>GeoRadar · {bucket.period} · {bucket.reservedMicroEur} µ€ réservés · {bucket.settledMicroEur} µ€ réglés · {bucket.unknownAttempts} facturations incertaines</p>}
      <button type="button" onClick={() => { telemetry.refresh(); spend.refresh() }}>Actualiser la télémétrie</button>
    </details>}
    {session?.capabilities.replay && <DemoReplay wid={wid} product={product} />}
  </>
}

function DemoReplay({ wid, product }: { wid: string; product: Product }) {
  const path = `${workspaceApi(wid)}/demo/scenarios`
  const resource = useApiResource<Scenarios>(path)
  const action = useAction()
  const router = useRouter()
  const pendingKeys = useRef(new Map<string, string>())
  const data = resource.data?.scenarios
  if (!data) return null
  const base = `/${product}/w/${wid}`
  const destination = {
    georadar: `${base}/scans`,
    rayonpulse: `${base}/audits`,
    allergenscan: `${base}/establishments/${data.allergen.establishmentId}/labels`,
  }[product]
  const completed = { georadar: data.geo.scanId, rayonpulse: data.rayon.auditId, allergenscan: data.allergen.scanId }[product]
  const options = {
    georadar: [["visibility", "Rejouer l’analyse Maison Valmont"]],
    rayonpulse: [["shelf-full", "Rejouer la baie entière"], ["shelf-partial", "Rejouer la vue partielle"]],
    allergenscan: [["brioche", "Rejouer la lecture Brioche"]],
  }[product]
  function start(scenario: string) {
    void action.run(async () => {
      const key = pendingKeys.current.get(scenario) ?? crypto.randomUUID()
      pendingKeys.current.set(scenario, key)
      const result = await apiRequest<{ id: string }>(`${path}/${scenario}`, jsonRequest("POST", undefined, { "Idempotency-Key": key }))
      pendingKeys.current.delete(scenario)
      router.push(`${destination}/${result.id}`)
    })
  }
  return <details className="work-details">
    <summary>Scénario de démonstration</summary>
    <p>Données de démonstration · Traitement exécuté localement · Aucun appel fournisseur.</p>
    {product === "rayonpulse" && <p>Capture du scénario · {formatDate(data.rayon.capturedAt, "Europe/Paris", true)}</p>}
    <Link href={`${destination}/${completed}`}>Consulter le scénario terminé</Link>
    <div className="toolbar">{options.map(([id, label]) => <button key={id} type="button"
      disabled={!resource.data?.workerHeartbeat || action.pending} onClick={() => start(id)}>{label}</button>)}</div>
    {!resource.data?.workerHeartbeat && <button type="button" onClick={resource.refresh}>Vérifier la disponibilité du worker</button>}
    <ActionError error={action.error} />
  </details>
}
