"use client"

import type { ShelfAuditConfirmInput, ShelfDiffFinding } from "@portfolio/contracts"
import { Check, ClipboardCheck } from "lucide-react"
import { useState, type FormEvent } from "react"

import { EmptyResult, ExtractionLabel, InitialsField, OperationFeedback, VisionInputs, type ExtractionSource } from "@/components/vision-console-controls"
import { useConsoleOperation } from "@/hooks/use-console-operation"
import { apiPost } from "@/lib/api"
import { prepareVisionImage } from "@/lib/vision-upload"

const AUDITS_PATH = "/rayonpulse/audits"
const fixtures = [
  { id: "bay-price-error", label: "Bay with price error" },
  { id: "bay-clean", label: "Clean bay" },
] as const

interface ShelfAudit {
  id: string
  bayCode: string
  reviewStatus: "REVIEW_REQUIRED" | "CLEAR" | "HUMAN_CONFIRMED" | "REJECTED"
  reviewerInitials: string | null
  tasks: { id: string; confirmed: boolean }[]
}

interface AuditResult {
  audit: ShelfAudit
  findings: ShelfDiffFinding[]
  errorCount: number
  extractionSource?: ExtractionSource
}

const reviewLabels = {
  CLEAR: ["Catalog match", "text-success"],
  REVIEW_REQUIRED: ["Review required", "text-warning"],
  HUMAN_CONFIRMED: ["Operator confirmed", "text-success"],
  REJECTED: ["Rejected", "text-danger"],
} as const

const findingTones: Record<ShelfDiffFinding["issueType"], string> = {
  OK: "text-success",
  PRICE_MISMATCH: "text-danger",
  PROMO_MISMATCH: "text-danger",
  NOT_OBSERVED: "text-warning",
  AMBIGUOUS_MATCH: "text-warning",
}

export function RayonPulseConsole() {
  const [result, setResult] = useState<AuditResult>()
  const [initials, setInitials] = useState("")
  const { busy, feedback, run } = useConsoleOperation()
  const inputFeedback = feedback?.area === "input" ? feedback : undefined
  const reviewFeedback = feedback?.area === "review" ? feedback : undefined

  async function loadAudit(path: string, signal: AbortSignal, body?: object) {
    const next = await apiPost<AuditResult>(path, body, signal)
    if (signal.aborted) return
    setResult(next)
    setInitials("")
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!result || initials.trim().length < 2) return
    const { audit } = result
    const body: ShelfAuditConfirmInput = {
      bayCode: audit.bayCode,
      // The service updates RestockTask rows by ID.
      confirmedSkuIds: audit.tasks.filter((task) => !task.confirmed).map((task) => task.id),
      reviewerInitials: initials.trim(),
    }
    void run("review", "Recording operator confirmation…", async (signal) => {
      const updated = await apiPost<ShelfAudit>(`${AUDITS_PATH}/${encodeURIComponent(audit.id)}/confirm`, body, signal)
      if (!signal.aborted) setResult({ ...result, audit: updated })
    })
  }

  const review = result && reviewLabels[result.audit.reviewStatus]
  const canConfirm = result && (result.audit.reviewStatus === "REVIEW_REQUIRED" || result.audit.reviewStatus === "CLEAR") &&
    result.extractionSource !== "fixture_fallback"

  return (
    <>
      <VisionInputs fixtures={fixtures} disabled={busy} pending={inputFeedback?.pending} error={inputFeedback?.error}
        onFixture={(id, label) => void run("input", `Auditing ${label.toLowerCase()}…`,
          (signal) => loadAudit(`${AUDITS_PATH}/fixture/${id}`, signal))}
        onUpload={(file) => void run("input", "Reading and auditing photo…", async (signal) =>
          loadAudit(`${AUDITS_PATH}/upload`, signal, await prepareVisionImage(file)))}>
        Choose a sample bay or upload a close-up of one shelf bay.
      </VisionInputs>

      <section className="workspace" aria-labelledby="audit-title">
        <div className="workspace-heading">
          <div className="min-w-0">
            <h2 className="text-section font-semibold tracking-tight" id="audit-title">Bay Spot Audit</h2>
            {result && <p className="numeric mt-1 text-label text-muted-foreground">
              {result.audit.bayCode} / {result.errorCount} flagged {result.errorCount === 1 ? "finding" : "findings"}
            </p>}
          </div>
          {review && result?.extractionSource !== "fixture_fallback" && <span className={`status-label ${review[1]}`}>{review[0]}</span>}
        </div>
        {result ? (
          <>
            <ExtractionLabel source={result.extractionSource} />
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Cent-variance ledger">
              <table className="data-table min-w-[690px]">
                <caption className="sr-only">Shelf audit findings and cent variance</caption>
                <thead><tr>
                  {["Catalog item / observed label", "EAN-13", "Shelf (¢)", "Expected (¢)", "Variance (¢)", "Result"].map((heading) => <th key={heading} scope="col">{heading}</th>)}
                </tr></thead>
                <tbody>
                  {result.findings.map((finding, index) => (
                    <tr key={`${finding.ean13 ?? "unmatched"}-${index}`}>
                      <th scope="row" className="min-w-44 font-medium">
                        <span lang="fr">{finding.detectedLabel}</span>
                        {finding.requiresReview && finding.priceVarianceCents === null &&
                          <span className="mt-1 block text-label font-normal text-muted-foreground">{finding.reason}</span>}
                      </th>
                      <td className="numeric">{finding.ean13 ?? "—"}</td>
                      <td className="numeric">{finding.shelfPriceCents ?? "—"}</td>
                      <td className="numeric">{finding.expectedPriceCents ?? "—"}</td>
                      <td className={`numeric ${finding.priceVarianceCents ? findingTones[finding.issueType] : ""}`}>
                        {finding.priceVarianceCents === null ? "—" : `${finding.priceVarianceCents > 0 ? "+" : ""}${finding.priceVarianceCents}`}
                      </td>
                      <td><span className={`status-label ${findingTones[finding.issueType]}`}>{finding.issueType}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canConfirm && (
              <form onSubmit={confirm} className="space-y-3 border-t px-5 py-4">
                <h3 className="text-body font-semibold">Operator confirmation</h3>
                <p className="text-small text-muted-foreground">Verify the ledger against the shelf before confirming the findings.</p>
                <div className="flex flex-wrap items-end gap-3">
                  <InitialsField value={initials} onChange={setInitials} disabled={busy} />
                  <button type="submit" className="action action-primary" disabled={busy || initials.trim().length < 2}>
                    <ClipboardCheck className="size-4" aria-hidden="true" /> Confirm findings
                  </button>
                </div>
                <OperationFeedback pending={reviewFeedback?.pending} error={reviewFeedback?.error} />
              </form>
            )}
            {result.audit.reviewerInitials && <p role="status" className="flex items-center gap-2 border-t px-5 py-4 text-small text-success">
              <Check className="size-4" aria-hidden="true" /> Confirmed by {result.audit.reviewerInitials}
            </p>}
          </>
        ) : <EmptyResult>Run a fixture or upload a photo to populate the cent-variance ledger.</EmptyResult>}
      </section>
    </>
  )
}
