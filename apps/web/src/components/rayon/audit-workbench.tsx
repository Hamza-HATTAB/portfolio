"use client"

import { formatErrorCode, formatFindingReason } from "@/lib/presentation-fr"
import Link from "next/link"
import { useEffect, useRef } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { OperationTimeline } from "../workbench/operation-timeline"
import { KpiStrip } from "../workbench/kpi-strip"
import { SourceBadge } from "../workbench/source-badge"
import { formatCents, formatDate, workspaceApi } from "@/lib/api"
import { ResourceState, Status, Title, useSelection } from "../workbench/controls"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { DecisionPanel, FindingEvidence } from "./decision-panel"
import { PhotoInspector } from "./photo-inspector"
import { outcomes, type Audit, type Finding } from "./types"

export function AuditWorkbench({ wid, aid, storeId }: { wid: string; aid: string; storeId?: string }) {
  const base = `/rayonpulse/w/${wid}`
  const canReview = useWorkspaceSession()?.capabilities.review
  const path = `${workspaceApi(wid)}/rayon/audits/${aid}`
  const resource = useApiResource<Audit>(path)
  const audit = resource.data
  const active = audit?.extractionStatus === "QUEUED" || audit?.extractionStatus === "RUNNING"
  const selection = useSelection()
  const reviewRef = useRef<HTMLDivElement>(null)
  const selectedKey = selection.get("ecart") ?? selection.get("etiquette")
  useEffect(() => {
    if (!selectedKey || !reviewRef.current) return
    const bounds = reviewRef.current.getBoundingClientRect()
    if (bounds.top > window.innerHeight * 0.85 || bounds.bottom < 0) {
      const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
      reviewRef.current.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced ? "auto" : "smooth" })
    }
  }, [selectedKey])
  if (!audit || resource.error) return <ResourceState resource={resource} />
  if (storeId && audit.bay?.storeId !== storeId) return <p role="alert">Audit introuvable dans ce magasin.</p>
  const observation = audit.observations?.find(item => item.id === selection.get("etiquette"))
  const finding = audit.findings?.find(item => item.id === selection.get("ecart"))
    ?? audit.findings?.find(item => item.observationId && item.observationId === observation?.id)
  const selectedObservation = observation ?? audit.observations?.find(item => item.id === finding?.observationId)
  const selectObservation = (id: string) => selection.set({ etiquette: id, ecart: null })
  const selectFinding = (item: Finding) => selection.set({ ecart: item.id, etiquette: item.observationId })
  const state = audit.extractionStatus === "COMPLETE" ? audit.reviewStatus : audit.extractionStatus
  return <>
    <Title eyebrow={audit.bay?.store?.name} actions={<Link className="button" href={`${base}/tasks`}>File de tâches</Link>}>Audit · Baie {audit.bayCode}</Title>
    <div className="toolbar">
      <Status tone={state === "REVIEWED" || state === "NO_FINDINGS" || state === "CLEAR" ? "ok" : state === "FAILED" || state === "REVIEW_REQUIRED" ? "warning" : "pending"}>{outcomes[state] ?? state}</Status>
      <SourceBadge source={audit.source} />
      <time dateTime={audit.capturedAt ?? audit.createdAt}>{formatDate(audit.capturedAt ?? audit.createdAt, audit.bay?.store?.timeZone, true)}</time>
      {audit.coverage && <span>{audit.coverage === "FULL_BAY" ? "Baie entière" : "Vue partielle"}</span>}
      {active && <button type="button" onClick={resource.refresh}>Actualiser</button>}
    </div>
    {audit.extractionStatus === "COMPLETE" && <KpiStrip metrics={[
      { label: "Étiquettes relevées", value: audit.observations?.length ?? 0 },
      { label: "Écarts", value: audit.findings?.filter(item => item.issue !== "OK").length ?? 0 },
      { label: "À vérifier", value: audit.findings?.filter(item => !item.decision && item.issue !== "OK").length ?? 0 },
      { label: "Décisions enregistrées", value: audit.findings?.filter(item => item.decision).length ?? 0 },
    ]} />}
    <OperationTimeline key={path} wid={wid} path={path} hasOperationEvents={audit.hasOperationEvents} active={active} refresh={resource.refresh} />
    {audit.failureCode && <p className="notice">{formatErrorCode(audit.failureCode)}</p>}
    <div className="shelf-work">
      <section className="photo-work"><h2>Photographie du rayon</h2>
        {audit.assetId && <PhotoInspector key={audit.assetId} src={`${workspaceApi(wid)}/assets/${audit.assetId}/view`}
          alt={`Photographie de la baie ${audit.bayCode}`} observations={audit.observations} selected={selectedObservation} onSelect={selectObservation}
          allowZoom={audit.extractionStatus !== "FAILED"} />}
        {!audit.assetId && <p>Aucune photo enregistrée pour cet audit.</p>}
        {!!audit.observations?.length && <div className="shelf-tags" aria-label="Étiquettes relevées">
          {audit.observations.map(item => <button key={item.id} type="button" aria-pressed={selectedObservation?.id === item.id} onClick={() => selectObservation(item.id)}>
            <span>{item.rawText}</span><strong>{formatCents(item.shelfCents)}</strong>
          </button>)}
        </div>}
      </section>
      <div className="shelf-review" ref={reviewRef}>
        {(finding || selectedObservation) && <FindingEvidence audit={audit} finding={finding} observation={selectedObservation} />}
        {canReview && <DecisionPanel key={audit.version} audit={audit} endpoint={path} etag={resource.etag}
          selected={finding} select={selectFinding} refreshed={resource.refresh} />}
        {audit.reviewStatus === "REVIEWED" && <ul className="review-summary">{audit.findings?.filter(item => item.decision).map(item =>
          <li key={item.id}><button type="button" aria-pressed={finding?.id === item.id} onClick={() => selectFinding(item)}>{outcomes[item.decision ?? ""]} · {formatFindingReason(item.reason)}</button></li>)}</ul>}
      </div>
    </div>
  </>
}
