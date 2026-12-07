"use client"

import type { ReviewStatus, ShelfAuditConfirmInput, ShelfDiffFinding } from "@portfolio/contracts"
import { Check, ClipboardCheck } from "lucide-react"
import { useState, type FormEvent } from "react"

import { CatalogManager } from "@/components/catalog-manager"
import { DownloadButton } from "@/components/download-button"
import { EmptyResult, EvidenceCapture, ExtractionLabel, InitialsField, OperationFeedback, VisionInputs, type Capture, type ExtractionSource } from "@/components/vision-console-controls"
import { useApiResource } from "@/hooks/use-api-resource"
import { useConsoleOperation } from "@/hooks/use-console-operation"
import { apiPost } from "@/lib/api"
import { prepareVisionImage } from "@/lib/vision-upload"

const path = "/rayonpulse/audits"
const fixtures = [
  { id: "bay-price-error", label: "Bay A04 / price variance" },
  { id: "bay-clean", label: "Bay A04 / matching prices" },
] as const
const sampleCapture: Capture = { src: "/fixtures/bay-a04.svg", name: "Bay A04 / shelf tags", source: "Sample fixture" }

interface Task extends Pick<ShelfDiffFinding, "issueType" | "ean13" | "detectedLabel" | "shelfPriceCents" | "expectedPriceCents"> {
  id: string
  confirmed: boolean
}

interface Audit {
  id: string
  bayCode: string
  reviewStatus: ReviewStatus | "CLEAR"
  reviewerInitials: string | null
  createdAt: string
  tasks: Task[]
}

interface AuditResult {
  audit: Audit
  extractionSource?: ExtractionSource
}

const findingTones: Record<Task["issueType"], string> = {
  PRICE_MISMATCH: "text-danger", PROMO_MISMATCH: "text-danger",
  NOT_OBSERVED: "text-warning", LOW_FACINGS: "text-warning", AMBIGUOUS_MATCH: "text-warning", OK: "text-success",
}

const auditDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "UTC" })

function auditStatus(audit: Audit) {
  if (audit.reviewStatus === "HUMAN_CONFIRMED") return "Confirmed"
  if (audit.reviewStatus === "REJECTED") return "Rejected"
  return audit.reviewStatus === "CLEAR" ? "Catalog match" : "Review required"
}

export function RayonPulseConsole() {
  const [captures, setCaptures] = useState<{ result: AuditResult; capture: Capture }[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [initials, setInitials] = useState("")
  const history = useApiResource<Audit[]>(path)
  const operation = useConsoleOperation()
  const input = operation.feedback?.area === "input" ? operation.feedback : undefined
  const review = operation.feedback?.area === "review" ? operation.feedback : undefined
  const live = captures.find((capture) => capture.result.audit.id === selectedId)
  const audit = live?.result.audit ?? history.data?.find((entry) => entry.id === selectedId)
  const fallback = live?.result.extractionSource === "fixture_fallback"
  const canConfirm = live && !fallback && audit?.reviewStatus === "REVIEW_REQUIRED"
  const canExport = audit && !fallback && (!!live || audit.reviewStatus === "HUMAN_CONFIRMED")

  function showResult(result: AuditResult, capture: Capture) {
    setCaptures((records) => [{ result, capture }, ...records.filter((record) => record.result.audit.id !== result.audit.id)].slice(0, 10))
    setSelectedId(result.audit.id)
    setInitials("")
    history.refresh()
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!audit || !live || !canConfirm || initials.trim().length < 2) return
    const body: ShelfAuditConfirmInput = {
      bayCode: audit.bayCode,
      confirmedSkuIds: audit.tasks.filter((task) => !task.confirmed).map((task) => task.id),
      reviewerInitials: initials.trim(),
    }
    void operation.run("review", "Confirming ledger…", async (signal) => {
      const updated = await apiPost<Audit>(`${path}/${encodeURIComponent(audit.id)}/confirm`, body, signal)
      if (!signal.aborted) showResult({ ...live.result, audit: updated }, live.capture)
    })
  }

  const saved = history.data ?? []
  const recent = [...captures.map(({ result }) => result.audit), ...saved.filter((entry) => !captures.some(({ result }) => result.audit.id === entry.id))]

  return (
    <>
      <div className="evidence-split">
        <EvidenceCapture title="Visual bay capture" capture={live?.capture ?? (audit ? undefined : sampleCapture)}>
          <VisionInputs fixtures={fixtures} disabled={operation.busy} pending={input?.pending} error={input?.error}
            onFixture={(id, label) => void operation.run("input", "Running shelf audit…", async (signal) => {
              const result = await apiPost<AuditResult>(`${path}/fixture/${id}`, undefined, signal)
              if (!signal.aborted) showResult(result, id === "bay-price-error" ? sampleCapture : { name: label, source: "Sample fixture" })
            })}
            onUpload={(file) => void operation.run("input", "Reading shelf tags…", async (signal) => {
              const image = await prepareVisionImage(file)
              const result = await apiPost<AuditResult>(`${path}/upload`, image, signal)
              if (!signal.aborted) showResult(result, { src: `data:${image.mimeType};base64,${image.imageBase64}`, name: file.name, source: "Uploaded evidence" })
            })} />
        </EvidenceCapture>
        <section className="evidence-review" aria-labelledby="ledger-title">
          <div className="section-bar">
            <div>
              <h2 id="ledger-title" className="section-heading">Integer-cent variance ledger</h2>
              {audit && <p className="mono-note">{audit.bayCode} / {audit.tasks.length} findings</p>}
            </div>
            {audit && !fallback && <span className={`status-label ${audit.reviewStatus === "REVIEW_REQUIRED" ? "text-warning" : audit.reviewStatus === "REJECTED" ? "text-danger" : "text-success"}`}>{auditStatus(audit)}</span>}
          </div>
          <div className="record-picker">
            <label className="form-field">Recent audits (UTC)
              <select className="field numeric" value={selectedId} disabled={operation.busy || !recent.length} onChange={(event) => {
                setSelectedId(event.target.value)
                setInitials("")
              }}>
                <option value="">{history.loading ? "Loading audits…" : "Select an audit"}</option>
                {recent.map((entry) => <option key={entry.id} value={entry.id}>{entry.bayCode} / {auditDate.format(new Date(entry.createdAt))} / {entry.id.slice(0, 6)}</option>)}
              </select>
            </label>
            {history.error && <button className="action" type="button" onClick={history.refresh}>Reload audits</button>}
          </div>
          {history.error && <p role="alert" className="section-message text-danger">{history.error}</p>}
          {audit ? <>
            <ExtractionLabel source={live?.result.extractionSource} />
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Shelf audit findings">
              <table className="data-table ledger-table">
                <thead><tr>{["Product / EAN-13", "Shelf (¢)", "Expected (¢)", "Δ (¢)", "Finding"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                <tbody>
                  {audit.tasks.map((task) => {
                    const variance = (task.issueType === "OK" || task.issueType === "PRICE_MISMATCH" || task.issueType === "PROMO_MISMATCH") &&
                      task.shelfPriceCents !== null && task.expectedPriceCents !== null ? task.shelfPriceCents - task.expectedPriceCents : null
                    return <tr key={task.id}>
                      <th scope="row" lang="fr" className="font-medium">{task.detectedLabel}<span className="mono-note block">{task.ean13 ?? "EAN unavailable"}</span></th>
                      <td className="numeric">{task.shelfPriceCents ?? "—"}</td>
                      <td className="numeric">{task.expectedPriceCents ?? "—"}</td>
                      <td className={`numeric ${variance ? findingTones[task.issueType] : ""}`}>{variance === null ? "—" : `${variance > 0 ? "+" : ""}${variance}`}</td>
                      <td><span className={`finding-label ${findingTones[task.issueType]}`}>{task.issueType}</span></td>
                    </tr>
                  })}
                  {!audit.tasks.length && <tr><td colSpan={5} className="text-muted-foreground">This audit has no findings.</td></tr>}
                </tbody>
              </table>
            </div>
            {canConfirm && <form onSubmit={confirm} className="review-form">
              <h3>Operator confirmation</h3>
              <p className="text-small text-muted-foreground">Verify the findings against the capture before recording confirmation.</p>
              <div className="form-actions">
                <InitialsField value={initials} onChange={setInitials} disabled={operation.busy} />
                <button type="submit" className="action action-primary" disabled={operation.busy || initials.trim().length < 2}><ClipboardCheck size={15} aria-hidden="true" /> Confirm findings</button>
              </div>
              <OperationFeedback pending={review?.pending} error={review?.error} />
            </form>}
            {!live && audit.reviewStatus === "REVIEW_REQUIRED" && <EmptyResult>Run a fresh audit to verify this bay against its source photo.</EmptyResult>}
            <div className="review-footer">
              {audit.reviewerInitials && <p role="status" className="flex items-center gap-2 text-small text-success"><Check size={15} aria-hidden="true" /> Confirmed by {audit.reviewerInitials}</p>}
              {canExport && <DownloadButton key={audit.id} path={`${path}/${encodeURIComponent(audit.id)}/export`} filename={`rayonpulse-${audit.id}.csv`}>Download CSV Restock Manifest</DownloadButton>}
            </div>
          </> : <EmptyResult>Upload a shelf photo or run a sample to compare shelf tags against the catalog.</EmptyResult>}
        </section>
      </div>
      <CatalogManager />
    </>
  )
}
