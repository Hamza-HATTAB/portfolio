"use client"

import { matchEuAllergensFr, type AllergenConfirmInput, type AllergenExtraction, type AllergenMatchSpan, type EuAllergen, type ReviewStatus } from "@portfolio/contracts"
import { CalendarDays, Check, ClipboardCheck } from "lucide-react"
import { useState, type FormEvent, type ReactNode } from "react"

import { MenuMatrix } from "@/components/menu-matrix"
import { EmptyResult, EvidenceCapture, ExtractionLabel, InitialsField, OperationFeedback, VisionInputs, type Capture, type ExtractionSource } from "@/components/vision-console-controls"
import { useApiResource } from "@/hooks/use-api-resource"
import { useConsoleOperation } from "@/hooks/use-console-operation"
import { allergenLabels, allergenOptions } from "@/lib/allergen-labels"
import { apiPost } from "@/lib/api"
import { prepareVisionImage } from "@/lib/vision-upload"

const SCANS_PATH = "/allergenscan/scans"
const fixtures = [
  { id: "brioche-beurre", label: "Brioche au beurre" },
  { id: "sauce-cesar", label: "Sauce César" },
  { id: "etiquette-floue", label: "Étiquette floue" },
] as const

const sampleCapture: Capture = { src: "/fixtures/brioche-label.svg", name: "Brioche au beurre / supplier label", source: "Sample fixture" }
const scanDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "UTC" })

interface LabelScan extends AllergenExtraction {
  id: string
  imageSha256: string
  createdAt: string
  matchedAllergens: EuAllergen[]
  reviewStatus: ReviewStatus
  reviewerInitials: string | null
}

interface ScanResult {
  scan: LabelScan
  ingredientMatches: AllergenMatchSpan[]
  precautionaryMatches: AllergenMatchSpan[]
  extractionSource?: ExtractionSource
}

export function AllergenScanConsole() {
  const [captures, setCaptures] = useState<{ result: ScanResult; capture: Capture }[]>([])
  const [selectedId, setSelectedId] = useState("")
  const history = useApiResource<LabelScan[]>(SCANS_PATH)
  const operation = useConsoleOperation()
  const input = operation.feedback?.area === "input" ? operation.feedback : undefined
  const saved = history.data ?? []
  const recent = [...captures.map(({ result }) => result.scan), ...saved.filter((entry) => !captures.some(({ result }) => result.scan.id === entry.id))]
  const live = captures.find((capture) => capture.result.scan.id === selectedId)
  const scan = live?.result.scan ?? recent.find((record) => record.id === selectedId)
  const extracted = live?.result ?? (scan && matchEuAllergensFr(scan.ingredientsTextFr, scan.precautionaryTextFr))
  const fallback = live?.result.extractionSource === "fixture_fallback"
  const review = scan?.reviewStatus === "HUMAN_CONFIRMED" ? ["Signed off", "text-success"]
    : scan?.reviewStatus === "REJECTED" ? ["Rejected", "text-danger"] : ["Sign-off required", "text-warning"]

  function showResult(result: ScanResult, capture: Capture) {
    setCaptures((records) => [{ result, capture }, ...records.filter((record) => record.result.scan.id !== result.scan.id)].slice(0, 10))
    setSelectedId(result.scan.id)
    history.refresh()
  }

  return (
    <>
      <div className="evidence-split">
        <EvidenceCapture title="Supplier label visual" capture={live?.capture ?? (scan ? undefined : sampleCapture)}>
          <VisionInputs fixtures={fixtures} disabled={operation.busy} pending={input?.pending} error={input?.error}
            onFixture={(id, label) => void operation.run("input", "Reading fixture label…", async (signal) => {
              const next = await apiPost<ScanResult>(`${SCANS_PATH}/fixture/${id}`, undefined, signal)
              if (!signal.aborted) showResult(next, id === "brioche-beurre" ? sampleCapture : { name: label, source: "Sample fixture" })
            })}
            onUpload={(file) => void operation.run("input", "Reading label photo…", async (signal) => {
              const image = await prepareVisionImage(file)
              const next = await apiPost<ScanResult>(`${SCANS_PATH}/upload`, image, signal)
              if (!signal.aborted) showResult(next, { src: `data:${image.mimeType};base64,${image.imageBase64}`, name: file.name, source: "Uploaded evidence" })
            })} />
        </EvidenceCapture>
        <section className="evidence-review" aria-labelledby="label-result-title">
          <div className="section-bar">
            <div>
              <h2 id="label-result-title" className="section-heading">Label review</h2>
              {scan && <p lang="fr" className="text-small text-muted-foreground">{scan.productName}</p>}
            </div>
            {scan && !fallback && <span className={`status-label ${review[1]}`}>{review[0]}</span>}
          </div>
          <div className="record-picker">
            <label className="form-field">Recent labels (UTC)
              <select className="field numeric" value={selectedId} disabled={operation.busy || !recent.length} onChange={(event) => setSelectedId(event.target.value)}>
                <option value="">{history.loading ? "Loading labels…" : "Select a label"}</option>
                {recent.map((entry) => <option key={entry.id} value={entry.id}>{entry.productName} / {scanDate.format(new Date(entry.createdAt))} / {entry.id.slice(0, 6)}</option>)}
              </select>
            </label>
            {history.error && <button className="action" type="button" onClick={history.refresh}>Reload labels</button>}
          </div>
          {history.error && <p className="section-message text-danger" role="alert">{history.error}</p>}
          {scan && extracted ? <>
            <ExtractionLabel source={live?.result.extractionSource} />
            <div className="label-evidence">
              <LabelSection title="Ingredients" text={scan.ingredientsTextFr} matches={extracted.ingredientMatches} />
              <LabelSection title={<>Precautionary <span lang="fr">(Peut contenir)</span></>}
                text={scan.precautionaryTextFr} matches={extracted.precautionaryMatches} />
            </div>
            <dl className="label-metadata">
              <div>
                <dt className="text-label text-muted-foreground">Date marking</dt>
                <dd className="flex flex-wrap items-center gap-2 text-small">
                  <span className={`status-label ${scan.dateType === "UNKNOWN" ? "text-warning" : ""}`}>
                    <CalendarDays size={14} aria-hidden="true" /> {scan.dateType === "UNKNOWN" ? "Unknown" : scan.dateType}
                  </span>
                  {scan.expiryIsoDate ? <time className="numeric" dateTime={scan.expiryIsoDate}>{scan.expiryIsoDate}</time>
                    : <span className="text-muted-foreground">Unreadable or absent</span>}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-label text-muted-foreground">SHA-256 fingerprint</dt>
                <dd><code className="numeric text-label wrap-anywhere">{scan.imageSha256}</code></dd>
              </div>
            </dl>
            {scan.reviewStatus === "HUMAN_CONFIRMED" ? <div className="review-footer">
              <p role="status" className="flex items-center gap-2 text-small text-success"><Check size={15} aria-hidden="true" /> Signed off by {scan.reviewerInitials}</p>
              <p className="text-small">Confirmed allergens <span className="text-muted-foreground">{scan.matchedAllergens.length ? scan.matchedAllergens.map((allergen) => allergenLabels[allergen]).join(", ") : "None recorded"}</span></p>
            </div> : live && !fallback && scan.reviewStatus === "REVIEW_REQUIRED" ?
              <LabelSignOff key={scan.id} scan={scan} operation={operation} onConfirm={(updated) => showResult({ ...live.result, scan: updated }, live.capture)} /> :
              !live && scan.reviewStatus === "REVIEW_REQUIRED" && <EmptyResult>Run a fresh scan to verify this record against its source label.</EmptyResult>}
          </> : <EmptyResult>Upload a legible supplier label or run a sample to review ingredients, trace warnings, and date marking.</EmptyResult>}
        </section>
      </div>
      <MenuMatrix scans={recent.filter((record) => record.reviewStatus === "HUMAN_CONFIRMED")} />
    </>
  )
}

function LabelSection({ title, text, matches }: { title: ReactNode; text: string | null; matches: AllergenMatchSpan[] }) {
  return (
    <div className="label-statement">
      <h3 className="text-body font-semibold">{title}</h3>
      {text ? <p lang="fr" className="text-small leading-relaxed wrap-anywhere">{text}</p>
        : <p className="text-small text-muted-foreground">No precautionary statement extracted.</p>}
      {matches.length ? <ul aria-label="Matched allergens" className="flex flex-wrap gap-2">
        {matches.map(({ allergen, matchedTerm }) => (
          <li key={allergen} className="status-label">
            {allergenLabels[allergen]} <span lang="fr" className="text-muted-foreground">({matchedTerm})</span>
          </li>
        ))}
      </ul> : <p className="text-label text-muted-foreground">No Annex II terms matched.</p>}
    </div>
  )
}

function LabelSignOff({ scan, operation, onConfirm }: {
  scan: LabelScan
  operation: ReturnType<typeof useConsoleOperation>
  onConfirm: (scan: LabelScan) => void
}) {
  const [allergens, setAllergens] = useState(scan.matchedAllergens)
  const [dateType, setDateType] = useState(scan.dateType)
  const [expiry, setExpiry] = useState(scan.expiryIsoDate ?? "")
  const [initials, setInitials] = useState("")
  const disabled = operation.busy
  const feedback = operation.feedback?.area === "review" ? operation.feedback : undefined

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || initials.trim().length < 2) return
    const body: AllergenConfirmInput = {
      confirmedAllergens: allergens,
      confirmedDateType: dateType,
      confirmedExpiryIsoDate: expiry || null,
      reviewerInitials: initials.trim(),
    }
    void operation.run("review", "Saving label sign-off…", async (signal) => {
      const updated = await apiPost<LabelScan>(`${SCANS_PATH}/${encodeURIComponent(scan.id)}/confirm`, body, signal)
      if (!signal.aborted) onConfirm(updated)
    })
  }

  return (
    <form onSubmit={confirm} className="review-form">
      <div>
        <h3 className="text-body font-semibold">Operator sign-off</h3>
        <p className="mt-1 text-small text-muted-foreground">Verify the allergens and date against the label, then enter your initials.</p>
      </div>
      <fieldset className="min-w-0" disabled={disabled}>
        <legend className="mb-2 text-small">Confirmed allergens</legend>
        <div className="allergen-options">
          {allergenOptions.map((allergen) => (
            <label key={allergen} className="checkbox-row">
              <input type="checkbox" checked={allergens.includes(allergen)}
                onChange={(event) => setAllergens(event.target.checked ? [...allergens, allergen] : allergens.filter((entry) => entry !== allergen))} />
              {allergenLabels[allergen]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="form-actions">
        <div className="form-field">
          <label htmlFor="review-date-type">Date type</label>
          <select id="review-date-type" className="field" value={dateType} disabled={disabled}
            onChange={(event) => setDateType(event.target.value as AllergenExtraction["dateType"])}>
            <option value="DLC">DLC</option>
            <option value="DDM">DDM</option>
            <option value="UNKNOWN">Unknown</option>
          </select>
        </div>
        <label className="form-field">
          Date on label
          <input className="field numeric" type="date" value={expiry} disabled={disabled} onChange={(event) => setExpiry(event.target.value)} max="9999-12-31" />
        </label>
        <InitialsField value={initials} onChange={setInitials} disabled={disabled} />
        <button className="action action-primary" type="submit" disabled={disabled || initials.trim().length < 2}>
          <ClipboardCheck className="size-4" aria-hidden="true" /> Sign off label
        </button>
      </div>
      <OperationFeedback pending={feedback?.pending} error={feedback?.error} />
    </form>
  )
}
