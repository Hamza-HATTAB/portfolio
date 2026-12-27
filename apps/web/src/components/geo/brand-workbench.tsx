"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useApiResource } from "@/hooks/use-api-resource"
import { formatDate, queryString, workspaceApi } from "@/lib/api"
import { ResourceState, RowLink, Title, useSelection } from "../workbench/controls"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { BrandEditor, CompetitorEditor } from "./brand-editor"
import { ScanAction } from "./prompt-editor"
import { VisibilityTrend } from "./visibility-trend"
import { runLabels, type Brand, type PromptSet, type Run, type Series } from "./types"

export function Brands({ wid }: { wid: string }) {
  const path = `${workspaceApi(wid)}/geo/brands`
  const brands = useApiResource<Brand[]>(path)
  const session = useWorkspaceSession()
  return <>
    <Title eyebrow="Visibilité dans les réponses IA">Marques suivies</Title>
    <ResourceState resource={brands} />
    {brands.data && <>
      <div className="geo-brands">
        {brands.data.map(brand => <RowLink href={`/georadar/w/${wid}/brands/${brand.id}`} key={brand.id}>
          <div><h2>{brand.name}</h2><p className="sampled">{brand.canonicalHost}</p><p>{brand.verticalFr}</p></div>
        </RowLink>)}
        {!brands.data.length && <p>Aucune marque dans cet espace.</p>}
      </div>
      {session?.capabilities.manage && <BrandEditor path={path} saved={brands.refresh} />}
    </>}
  </>
}

export function BrandWorkbench({ wid, bid }: { wid: string; bid: string }) {
  const router = useRouter()
  const session = useWorkspaceSession()
  const base = `/georadar/w/${wid}`
  const path = `${workspaceApi(wid)}/geo/brands/${bid}`
  const detail = useApiResource<Brand>(path)
  const brands = useApiResource<Brand[]>(`${workspaceApi(wid)}/geo/brands`)
  const sets = useApiResource<PromptSet[]>(detail.data && !detail.data.archivedAt ? `${path}/prompt-sets` : undefined)
  const runs = useApiResource<Run[]>(detail.data ? `${path}/scans` : undefined)
  const selection = useSelection()
  const revisions = sets.data?.flatMap(set => set.revisions.map(item => ({ ...item, name: set.name }))) ?? []
  const revision = revisions.find(item => item.id === selection.get("revision"))?.id ?? revisions[0]?.id
  const source = selection.get("source") ?? (session?.demo ? "REPLAY" : "LIVE")
  const trends = useApiResource<{ series: Series[] }>(detail.data ? `${path}/trends${queryString({ promptRevisionId: revision, source: source === "REPLAY" ? source : undefined })}` : undefined)
  const seriesIndex = Number(selection.get("cohorte") ?? 0)
  const series = trends.data?.series[seriesIndex] ?? trends.data?.series[0]
  const from = selection.get("de")
  const to = selection.get("au")
  const inRange = (instant: string) => {
    const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short" }).format(new Date(instant))
    return (!from || date >= from) && (!to || date <= to)
  }
  const points = series?.points.filter(point => inRange(point.createdAt)) ?? []
  const latest = points.at(-1)?.metrics.find(metric => metric.brandId === bid)
  const lastId = points.at(-1)?.scanId
  const lastSamples = useApiResource<import("./types").Sample[]>(lastId ? `${workspaceApi(wid)}/geo/scans/${lastId}/samples` : undefined)
  const recordedCosts = lastSamples.data?.flatMap(sample => sample.costMicroEur == null ? [] : [Number(sample.costMicroEur)]) ?? []
  const cost = recordedCosts.length ? new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 6 }).format(recordedCosts.reduce((a, b) => a + b, 0) / 1_000_000) : "Non renseigné"
  if (!detail.data) return <ResourceState resource={detail} />
  const brand = detail.data
  return <>
    <Title eyebrow={brand.canonicalHost} actions={<Link className="button" href={`${base}/brands/${bid}/prompts`}>Jeux de requêtes</Link>}>{brand.name}</Title>
    <div className="toolbar geo-filters">
      <label>Source <select value={source} onChange={event => selection.set({ source: event.target.value, cohorte: null, point: null })}>
        <option value="LIVE">En direct</option><option value="REPLAY">Démonstration · Rejeu</option>
      </select></label>
      <label>Marque <select value={bid} onChange={event => router.push(`${base}/brands/${event.target.value}`)}>
        {(brands.data?.some(other => other.id === bid) ? brands.data : [brand, ...(brands.data ?? [])]).map(other => <option key={other.id} value={other.id}>{other.name}</option>)}
      </select></label>
      <label>Révision <select value={revision ?? ""} onChange={event => selection.set({ revision: event.target.value, cohorte: null, point: null })}>
        {!revisions.length && <option value="">Aucune révision</option>}
        {revisions.map(item => <option key={item.id} value={item.id}>{item.name} · r{item.number}</option>)}
      </select></label>
      <label>Du <input type="date" value={from ?? ""} onChange={event => selection.set({ de: event.target.value, point: null })} /></label>
      <label>Au <input type="date" min={from} value={to ?? ""} onChange={event => selection.set({ au: event.target.value, point: null })} /></label>
    </div>
    <p>Concurrents · {brand.competitors?.map(item => item.competitorBrand.name).join(", ") || "Aucun concurrent configuré"}</p>
    <ResourceState resource={sets} /><ResourceState resource={trends} />
    {(trends.data?.series.length ?? 0) > 1 && <label>Série comparable <select value={seriesIndex} onChange={event => selection.set({ cohorte: event.target.value, point: null })}>
      {trends.data?.series.map((item, index) => <option key={index} value={index}>
        {item.comparisonSnapshot.requestedModel ?? "Modèle non renseigné"} · {item.comparisonSnapshot.competitors.map(other => other.name).join(", ") || "Sans concurrent"} · {formatDate(item.points[0].createdAt)}
      </option>)}
    </select></label>}
    {series ? <VisibilityTrend series={series} points={points} brandId={bid} scanBase={`${base}/scans`}
      selected={selection.get("point")} onSelect={id => selection.set({ point: id })} /> : trends.data && <p className="notice">Aucune série disponible pour cette révision.</p>}
    <div className="geo-admission">
      <div><h2>Dernière mesure de la série</h2>
        <p>Couverture · {latest ? `${latest.successful} / ${latest.attempted} réponses sourcées` : "Aucune mesure"}</p>
        <p>Coût enregistré · <span className="sampled">{cost}</span>{recordedCosts.length > 0 && recordedCosts.length < (lastSamples.data?.length ?? 0) ? " (sous-total)" : ""}</p>
      </div>
      {session?.capabilities.operate && <ScanAction path={`${path}/scans`} href={`${base}/scans`} revision={revision} disabled={Boolean(brand.archivedAt)} />}
    </div>
    {session?.capabilities.manage && !brand.archivedAt && <div className="toolbar">
      <BrandEditor path={path} brand={brand} saved={detail.refresh} />
      {brands.data && <CompetitorEditor path={path} brand={brand} brands={brands.data} saved={() => { detail.refresh(); trends.refresh() }} />}
    </div>}
    <section className="ruled-section"><h2>Historique des analyses</h2><ResourceState resource={runs} />
      {runs.data?.filter(run => inRange(run.createdAt)).map(run => <RowLink key={run.id} href={`${base}/scans/${run.id}`}>
        <span>{formatDate(run.createdAt, "Europe/Paris", true)}</span>
        <span>{runLabels[run.status] ?? run.status}{run.source === "REPLAY" ? " · Rejeu" : run.source !== "LIVE" ? " · Archive" : ""}</span>
      </RowLink>)}
      {runs.data && !runs.data.some(run => inRange(run.createdAt)) && <p>Aucune analyse dans cette période.</p>}
    </section>
  </>
}
