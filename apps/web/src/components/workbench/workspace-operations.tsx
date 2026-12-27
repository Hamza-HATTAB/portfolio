"use client"

import Link from "next/link"
import { useEffect } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { formatDate, workspaceApi } from "@/lib/api"
import { scenarios, scenarioDestination, type Scenario, type ScenarioManifest } from "@/lib/demo-scenarios"
import { DemoLauncher } from "./demo-launcher"
import { SourceBadge } from "./source-badge"
import { ResourceState } from "./controls"
import type { Product } from "./navigation"
import { useWorkspaceSession, WorkspaceSessionStatus } from "./workspace-session"

type Telemetry = { checkedAt?: string; workerHeartbeat: string | null; pendingOutbox: number; oldestPendingAt?: string; evidenceFiles: number; auditEvents: number }
type Spend = { buckets: { period: string; reservedMicroEur: string; settledMicroEur: string; unknownAttempts: number }[] }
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
  const heartbeat = telemetry.data?.workerHeartbeat
  const checkedAt = telemetry.data?.checkedAt
  const worker = heartbeat && checkedAt
    ? Date.parse(checkedAt) - Date.parse(heartbeat) <= 20_000 ? "actif" : "signal ancien"
    : "indisponible"
  return <>
    <WorkspaceSessionStatus wid={wid} />
    {telemetry.data && <details className="work-details">
      <summary>Architecture · Worker {worker} · {telemetry.data.pendingOutbox} en attente</summary>
      {telemetry.data.oldestPendingAt && <p>Premier événement en attente · {formatDate(telemetry.data.oldestPendingAt)}</p>}
      <p>{telemetry.data.evidenceFiles} preuves enregistrées · {telemetry.data.auditEvents} événements d’audit</p>
      {bucket && <p>GeoRadar · {bucket.period} · {bucket.reservedMicroEur} µ€ réservés · {bucket.settledMicroEur} µ€ réglés · {bucket.unknownAttempts} facturations incertaines</p>}
      <button type="button" onClick={() => { telemetry.refresh(); spend.refresh() }}>Actualiser la télémétrie</button>
    </details>}
    {session?.capabilities.replay && <DemoReplay wid={wid} product={product} />}
  </>
}

function DemoReplay({ wid, product }: { wid: string; product: Product }) {
  const resource = useApiResource<ScenarioManifest>(`${workspaceApi(wid)}/demo/scenarios`)
  const data = resource.data?.scenarios
  const options = (Object.keys(scenarios) as Scenario[]).filter(id => scenarios[id].product === product)
  return <section className="demo-replay" aria-label="Scénario de démonstration">
    <div className="toolbar"><SourceBadge source="REPLAY" />
      {data && <Link href={scenarioDestination(wid, product, data)}>Consulter le scénario terminé</Link>}
    </div>
    <ResourceState resource={resource} />
    {data ? options.map(id => <DemoLauncher key={id} scenario={id} wid={wid} manifest={data} />)
      : resource.data && <p>Les données de démonstration ne sont pas installées.</p>}
  </section>
}
