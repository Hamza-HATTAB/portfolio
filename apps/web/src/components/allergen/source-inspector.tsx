"use client"

import { Select, Summary } from "@/components/workbench/form-controls"
import { formatErrorCode } from "@/lib/presentation-fr"
import Link from "next/link"
import { useState } from "react"
import { EU_ALLERGEN_LABELS_FR } from "@portfolio/contracts"
import { useApiResource } from "@/hooks/use-api-resource"
import { OperationTimeline } from "../workbench/operation-timeline"
import { KpiStrip } from "../workbench/kpi-strip"
import { SourceBadge } from "../workbench/source-badge"
import { apiRequest, apiResponse, formatDate, jsonRequest, workspaceApi } from "@/lib/api"
import { ActionError, MarkedText, ResourceState, Status, Title, useAction } from "../workbench/controls"
import { PhotoInspector } from "../rayon/photo-inspector"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { RevisionTimeline } from "./revision-timeline"
import { labelStates, sectionFields, sections, type Evidence, type ScanDetail, type Sections } from "./types"

export function LabelIdentity({ detail }: { detail: ScanDetail }) {
  const { scan, currentRevision } = detail
  const line = scan.deliveryLine
  return <dl className="label-identity">
    <div><dt>Fournisseur</dt><dd>{line.delivery.supplier.name}</dd></div>
    <div><dt>Produit</dt><dd>{line.supplierProduct.name}</dd></div>
    <div><dt>Lot</dt><dd>{line.lotCode}</dd></div>
    <div><dt>Réception</dt><dd>{formatDate(line.delivery.receivedAt, line.delivery.establishment.timeZone, true)}</dd></div>
    <div><dt>Révision</dt><dd>{currentRevision?.number ?? "En attente"}</dd></div>
  </dl>
}

export function LabelWording({ text, evidence = [] }: { text: Sections; evidence?: Evidence[] }) {
  return <div className="label-wording">{(Object.keys(sectionFields) as (keyof Sections)[]).map(key => {
    if (key === "otherTextFr" && !text[key]) return null
    return <section key={key}><h3>{sectionFields[key]}</h3>
      {text[key] ? <blockquote><MarkedText text={text[key]} ranges={evidence.filter(item => item.sourceField === key)
        .map(item => ({ start: item.startOffset, end: item.endOffset }))} /></blockquote> : <p>Aucun texte dans cette section.</p>}
    </section>
  })}</div>
}

export function SourceInspector({ wid, eid, id }: { wid: string; eid: string; id: string }) {
  const session = useWorkspaceSession()
  const [selectedPhoto, setSelectedPhoto] = useState(0)
  const base = `${workspaceApi(wid)}/allergen`
  const path = `${base}/scans/${id}`
  const detail = useApiResource<ScanDetail>(path)
  const data = detail.data
  const state = data?.scan.extractionStatus
  const active = state === "QUEUED" || state === "RUNNING"
  if (!data || detail.error) return <ResourceState resource={detail} />
  if (data.scan.establishmentId !== eid) return <p role="alert">Étiquette introuvable dans cet établissement.</p>
  const { scan, currentRevision, evidence } = data
  const menu = `/allergenscan/w/${wid}/establishments/${eid}/menu`
  const photos = scan.photos?.length ? scan.photos : scan.assetId ? [{ assetId: scan.assetId, kind: "SOURCE", region: undefined }] : []
  const photo = photos[selectedPhoto] ?? photos[0]
  const asset = photo ? `${workspaceApi(wid)}/assets/${encodeURIComponent(photo.assetId)}/view` : undefined
  const title = photo && photoTitle(photo.kind)
  const source = currentRevision?.correctedSections ?? scan.rawSections ?? {}
  return <>
    <Title eyebrow={scan.deliveryLine.delivery.supplier.name} actions={<Link className="button" href={`/allergenscan/w/${wid}/establishments/${eid}/deliveries`}>Réceptions</Link>}>{scan.deliveryLine.supplierProduct.name}</Title>
    <LabelIdentity detail={data} />
    <div className="toolbar">
      <Status tone={state === "FAILED" ? "warning" : state === "COMPLETE" ? "ok" : "pending"}>{labelStates[state ?? ""] ?? state}</Status>
      <SourceBadge source={scan.source} />
      {active && <button type="button" onClick={detail.refresh}>Actualiser</button>}
    </div>
    <KpiStrip label="Preuves de la révision" metrics={[
      { label: "Photographies", value: photos.length },
      { label: "Mentions à vérifier", value: evidence.filter(item => item.decision === "PENDING" || item.decision === "UNREVIEWED").length },
      { label: "Révision", value: currentRevision ? `r${currentRevision.number}` : "—" },
      { label: "Signature", value: currentRevision?.status === "SIGNED" ? "Signée" : "En attente" },
    ]} />
    <OperationTimeline key={path} wid={wid} path={path} hasOperationEvents={data.hasOperationEvents} active={active} refresh={detail.refresh} />
    {scan.failureCode && <p className="notice">{formatErrorCode(scan.failureCode)} · Reprenez une photo ou saisissez une transcription vérifiée.</p>}
    <div className="label-work">
      <section><h2>{currentRevision?.reason ? "Transcription de la révision" : "Texte relevé sur l’étiquette"}</h2>
        <LabelWording text={source} evidence={evidence} />
        <p>Date imprimée · {currentRevision?.dateWording ?? scan.dateWording ?? "Illisible ou absente"}</p>
        {currentRevision?.dateValue && <p>{currentRevision.dateKind} · {currentRevision.dateValue}</p>}
        {currentRevision?.reason && <details className="work-details"><Summary>Comparer les transcriptions</Summary>
          <div className="revision-diff"><div><h3>Lecture initiale</h3><LabelWording text={scan.rawSections ?? {}} /></div>
            <div><h3>Révision {currentRevision.number}</h3><LabelWording text={source} evidence={evidence} /></div></div>
        </details>}
      </section>
      <section><h2>Photo de la source</h2>
        {photos.length > 1 && <div className="toolbar" aria-label="Photos de l’étiquette">{photos.map((item, index) =>
          <button key={`${item.assetId}:${index}`} type="button" aria-pressed={photo === item} onClick={() => setSelectedPhoto(index)}>
            {index + 1} · {photoTitle(item.kind)}
          </button>)}</div>}
        {photo && asset && title && <figure key={photo.assetId}>
          <figcaption>{title}</figcaption>
          <PhotoInspector key={selectedPhoto} src={asset} alt={`Étiquette originale du lot ${scan.deliveryLine.lotCode}`} allowLightbox
            selected={photo.region ? { id: photo.assetId, ordinal: selectedPhoto, rawText: title, box: photo.region } : undefined} />
          <TechnicalDetails asset={asset} sha={photo.assetId === scan.assetId ? scan.sha256 : undefined} />
        </figure>}
        {!photos.length && <p>Aucune photographie disponible.</p>}
      </section>
    </div>
    {!active && session?.capabilities.review && <Correction key={`${currentRevision?.id}:${currentRevision?.version}`} path={path} detail={data} saved={detail.refresh} />}
    {session?.capabilities.sign && currentRevision?.status === "DRAFT" && <SignForm key={currentRevision.id} path={`${base}/label-revisions/${currentRevision.id}/sign`} detail={data}
      etag={detail.etag} saved={detail.refresh} />}
    {currentRevision && <RevisionTimeline revision={currentRevision} scanPath={path} base={base} menu={menu} timeZone={scan.deliveryLine.delivery.establishment.timeZone} />}
  </>
}

function photoTitle(kind: string) {
  return sections[kind as keyof typeof sections] ?? ({ DATE: "Date imprimée", LOT: "Lot" }[kind] ?? "Source")
}

function TechnicalDetails({ asset, sha }: { asset: string; sha?: string }) {
  const action = useAction()
  const [computed, setComputed] = useState("")
  return <details className="work-details"><Summary>Détails techniques</Summary>
    {sha || computed ? <p>SHA-256 <code>{sha ?? computed}</code></p>
      : <button type="button" disabled={action.pending} onClick={() => void action.run(async () => {
        const response = await apiResponse(asset)
        const content = await response.arrayBuffer()
        if (!crypto.subtle) throw new Error("Le calcul de l’empreinte exige une connexion sécurisée.")
        const digest = await crypto.subtle.digest("SHA-256", content)
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
        const stored = response.headers.get("X-Evidence-Sha256")
        if (stored && stored !== hash) throw new Error("L’empreinte conservée diffère de celle de la photo reçue.")
        setComputed(hash)
      })}>Calculer le SHA-256 de la photo servie</button>}
    <ActionError error={action.error} />
  </details>
}

function Correction({ path, detail, saved }: { path: string; detail: ScanDetail; saved: () => void }) {
  const action = useAction()
  const source = detail.currentRevision?.correctedSections ?? detail.scan.rawSections ?? {}
  return <details className="work-details label-correction" key={detail.currentRevision?.id}><Summary>Corriger la transcription</Summary>
    <form className="work-form" onSubmit={action.submit(async form => {
      await apiRequest(`${path}/revisions`, jsonRequest("POST", {
        correctedSections: Object.fromEntries(Object.keys(sectionFields).map(key => [key, String(form.get(key)) || null])),
        baseRevision: detail.currentRevision ? { id: detail.currentRevision.id, version: detail.currentRevision.version } : null,
        dateWording: String(form.get("date")) || null, reason: String(form.get("reason")),
      }))
      saved()
    })}>
      {(Object.keys(sectionFields) as (keyof Sections)[]).map(key => <label key={key}>{sectionFields[key]}
        <textarea name={key} placeholder="Recopiez la mention exacte" rows={3} defaultValue={source[key] ?? ""} maxLength={6000} />
      </label>)}
      <label>Date imprimée <input name="date" placeholder="Ex. : 30/12/2026" defaultValue={detail.currentRevision?.dateWording ?? detail.scan.dateWording} maxLength={500} /></label>
      <label>Motif de la correction <textarea name="reason" placeholder="Expliquez la correction" required maxLength={1000} /></label>
      <button className="primary" disabled={action.pending}>Créer une révision</button><ActionError error={action.error} />
      {action.error && <button type="button" onClick={saved}>Recharger la révision</button>}
    </form>
  </details>
}

function SignForm({ path, detail, etag, saved }: { path: string; detail: ScanDetail; etag?: string; saved: () => void }) {
  const action = useAction()
  const [date, setDate] = useState("")
  const revision = detail.currentRevision
  return <section className="ruled-section"><h2>Vérifier et signer la révision</h2>
    <form className="work-form" onSubmit={action.submit(async form => {
      if (!etag) return
      await apiRequest(path, jsonRequest("POST", {
        decisions: detail.evidence.map(item => ({
          evidenceId: item.id, decision: form.get(item.id), ...(form.get(`reason-${item.id}`) && { reason: form.get(`reason-${item.id}`) }),
        })),
        dateDecision: date, ...(form.get("dateReason") && { reason: form.get("dateReason") }),
      }, { "If-Match": etag }))
      saved()
    })}>
      {detail.evidence.map(item => <fieldset key={item.id}><legend>{EU_ALLERGEN_LABELS_FR[item.category]} · {sections[item.section as keyof typeof sections] ?? item.section}</legend>
        <blockquote><mark>{item.originalQuote}</mark></blockquote>
        {item.caveat && <p>{item.caveat}</p>}
        <label>Décision · {item.substanceFr} <Select name={item.id} required defaultValue="">
          <option value="">Choisir</option><option value="CONFIRMED">Confirmer</option><option value="DISMISSED">Écarter</option>
        </Select></label>
        <label>Motif <input name={`reason-${item.id}`} placeholder="Justifiez la décision" maxLength={1000} required={item.basis === "SULPHITE_THRESHOLD_UNRESOLVED"} /></label>
      </fieldset>)}
      <label>Décision sur la date <Select value={date} onChange={event => setDate(event.target.value)} required>
        <option value="">Choisir</option><option value="ACCEPTED" disabled={revision?.dateKind === "UNREADABLE"}>Accepter la date relevée</option>
        <option value="NOT_APPLICABLE">Documenter comme non applicable</option>
      </Select></label>
      <label>Justification de la date <input name="dateReason" placeholder="Expliquez votre décision sur la date" required={date === "NOT_APPLICABLE"} maxLength={1000} /></label>
      <button className="primary" disabled={!etag || action.pending}>Signer la révision</button>
      <ActionError error={action.error} />
      {action.error && <button onClick={saved} type="button">Recharger la révision</button>}
    </form>
  </section>
}
