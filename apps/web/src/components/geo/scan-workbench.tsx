"use client"

import { Select } from "@/components/workbench/form-controls"
import { useCallback } from "react"
import { formatErrorCode } from "@/lib/presentation-fr"
import Link from "next/link"
import { useApiResource } from "@/hooks/use-api-resource"
import { OperationTimeline } from "../workbench/operation-timeline"
import { SourceBadge } from "../workbench/source-badge"
import { downloadApiFile, formatDate, safeHttpUrl, workspaceApi } from "@/lib/api"
import { ActionError, Inspector, ResourceState, Status, Title, useAction, useSelection } from "../workbench/controls"
import { PagePatch } from "./page-patch"
import { SampleInspector } from "./sample-inspector"
import { runLabels, sampleLabels, type Run, type Sample } from "./types"
import { Cohort } from "./visibility-trend"

export function ScanWorkbench({ wid, sid }: { wid: string; sid: string }) {
  const path = `${workspaceApi(wid)}/geo/scans/${sid}`
  const scan = useApiResource<Run>(path)
  const samples = useApiResource<Sample[]>(`${path}/samples`)
  const selection = useSelection()
  const action = useAction()
  const run = scan.data
  const active = run?.status === "QUEUED" || run?.status === "RUNNING"
  const { refresh: refreshScan } = scan
  const { refresh: refreshSamples } = samples
  const refresh = useCallback(() => { refreshScan(); refreshSamples() }, [refreshScan, refreshSamples])
  const brands = run?.comparisonSnapshot ? [run.comparisonSnapshot.primary, ...run.comparisonSnapshot.competitors] : []
  const brandId = selection.get("marque") ?? run?.brandId ?? ""
  const sample = samples.data?.find(item => item.id === selection.get("reponse"))
  const page = run?.pages?.find(item => item.id === selection.get("page"))
  const status = selection.get("etat")
  const rows = samples.data?.filter(item => !status || item.status === status)
  return <>
    <Title eyebrow={run?.comparisonSnapshot?.primary.name ?? "GeoRadar FR"} actions={run && <Link href={`/georadar/w/${wid}/brands/${run.brandId}`}>Retour à la tendance</Link>}>Analyse de visibilité</Title>
    <ResourceState resource={scan} />
    {run && <>
      <div className="toolbar"><Status tone={run.status === "COMPLETE" ? "ok" : active ? "pending" : "warning"}>{runLabels[run.status] ?? run.status}</Status>
        <SourceBadge source={run.source} />
        <time dateTime={run.createdAt}>{formatDate(run.createdAt, "Europe/Paris", true)}</time>
        {active && <button type="button" onClick={refresh}>Actualiser</button>}
        {!!run.pages?.length && <button type="button" disabled={action.pending} onClick={() => void action.run(() => downloadApiFile(`${path}/report.md`, "analyse-georadar.md"))}>Rapport Markdown</button>}
      </div>
      <OperationTimeline key={path} wid={wid} path={path} hasOperationEvents={run.hasOperationEvents} active={active} refresh={refresh} />
      <ActionError error={action.error} />
      {run.failureCode && <p className="notice sampled">{formatErrorCode(run.failureCode)}</p>}
      <div className={`split-work ${sample || page ? "has-inspector" : ""}`}>
        <div className="work-content">
          <Cohort metric={run.metrics?.find(item => item.brandId === brandId)} />
          {!run.metrics?.some(item => item.successful) && <p>Aucune réponse exploitable</p>}
          <section className="ruled-section"><h2>Réponses échantillonnées</h2>
            <div className="toolbar">
              {!!brands.length && <label>Marque comparée <Select value={brandId} onChange={event => selection.set({ marque: event.target.value })}>
                {brands.map(brand => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
              </Select></label>}
              <label>État de la réponse <Select value={status ?? ""} onChange={event => selection.set({ etat: event.target.value, reponse: null, citation: null })}>
                <option value="">Tous les états</option>
                {Array.from(new Set(samples.data?.map(item => item.status))).map(value => <option key={value} value={value}>{sampleLabels[value] ?? value}</option>)}
              </Select></label>
            </div>
            <ResourceState resource={samples} />
            {rows?.map(item => <button className="record-row" type="button" aria-pressed={sample?.id === item.id} key={item.id} onClick={() => selection.set({ reponse: item.id, citation: null, page: null, operation: null })}>
              <span>{item.promptText ?? item.promptFr}</span><Status tone={item.status === "OK" ? "ok" : "warning"}>{sampleLabels[item.status] ?? item.status}</Status>
            </button>)}
            {rows && !rows.length && <p>Aucun échantillon pour cet état.</p>}
          </section>
          <section className="ruled-section"><h2>Pages et correctifs JSON-LD</h2>
            {run.pages?.map(item => <button className="record-row" type="button" key={item.id} aria-pressed={page?.id === item.id}
              onClick={() => selection.set({ page: item.id, operation: null, reponse: null, citation: null })}>{item.finalUrl || item.requestedUrl}</button>)}
            {!run.pages?.length && <p>Aucune page enregistrée.</p>}
          </section>
        </div>
        {(sample || page) && <Inspector revealKey={sample?.id ?? page?.id} title={sample ? "Réponse et citations" : "Correctif et extraits"}
          close={() => selection.set({ reponse: null, citation: null, page: null, operation: null })}>
          {sample && <SampleInspector sample={sample} brandId={brandId} citationId={selection.get("citation")} selectCitation={id => selection.set({ citation: id })}
            openPatch={url => {
              const target = safeHttpUrl(url)
              if (!target) return
              const matching = run.pages?.find(item => [item.finalUrl, item.requestedUrl].some(value => safeHttpUrl(value) === target))
              return matching ? () => selection.set({ page: matching.id, operation: null, reponse: null, citation: null }) : undefined
            }} />}
          {page && <PagePatch page={page} endpoint={`${path}/pages/${page.id}/patch`} operation={selection.get("operation")} select={id => selection.set({ operation: id })} />}
        </Inspector>}
      </div>
    </>}
  </>
}
