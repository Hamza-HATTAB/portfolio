"use client"

import type { AllergenConfirmInput, AllergenExtraction, AllergenMatchSpan, EuAllergen, ReviewStatus } from "@portfolio/contracts"
import { CalendarDays, Check, ClipboardCheck } from "lucide-react"
import { useState, type FormEvent, type ReactNode } from "react"

import { EmptyResult, ExtractionLabel, InitialsField, OperationFeedback, VisionInputs, type ExtractionSource } from "@/components/vision-console-controls"
import { useConsoleOperation } from "@/hooks/use-console-operation"
import { apiPost } from "@/lib/api"
import { prepareVisionImage } from "@/lib/vision-upload"

const SCANS_PATH = "/allergenscan/scans"
const fixtures = [
  { id: "brioche-beurre", label: "Brioche au beurre" },
  { id: "sauce-cesar", label: "Sauce César" },
  { id: "etiquette-floue", label: "Étiquette floue" },
] as const

const allergenLabels: Record<EuAllergen, string> = {
  GLUTEN: "Gluten",
  CRUSTACEANS: "Crustaceans",
  EGGS: "Eggs",
  FISH: "Fish",
  PEANUTS: "Peanuts",
  SOYBEANS: "Soybeans",
  MILK: "Milk",
  NUTS: "Tree nuts",
  CELERY: "Celery",
  MUSTARD: "Mustard",
  SESAME: "Sesame",
  SULPHITES: "Sulphites",
  LUPIN: "Lupin",
  MOLLUSCS: "Molluscs",
}
const allergenOptions = Object.keys(allergenLabels) as EuAllergen[]

interface LabelScan extends AllergenExtraction {
  id: string
  imageSha256: string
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
  const [result, setResult] = useState<ScanResult>()
  const operation = useConsoleOperation()
  const inputFeedback = operation.feedback?.area === "input" ? operation.feedback : undefined
  const scan = result?.scan
  const review = scan?.reviewStatus === "HUMAN_CONFIRMED" ? ["Signed off", "text-success"]
    : scan?.reviewStatus === "REJECTED" ? ["Rejected", "text-danger"] : ["Sign-off required", "text-warning"]

  async function loadScan(path: string, signal: AbortSignal, body?: object) {
    const next = await apiPost<ScanResult>(path, body, signal)
    if (!signal.aborted) setResult(next)
  }

  return (
    <>
      <VisionInputs fixtures={fixtures} disabled={operation.busy} pending={inputFeedback?.pending} error={inputFeedback?.error}
        onFixture={(id, label) => void operation.run("input", `Reading ${label}…`,
          (signal) => loadScan(`${SCANS_PATH}/fixture/${id}`, signal))}
        onUpload={(file) => void operation.run("input", "Reading label photo…", async (signal) =>
          loadScan(`${SCANS_PATH}/upload`, signal, await prepareVisionImage(file)))}>
        Choose a French label fixture or upload a close-up with legible text and date marking.
      </VisionInputs>

      <section className="workspace" aria-labelledby="label-result-title">
        <div className="workspace-heading">
          <div className="min-w-0">
            <h2 id="label-result-title" className="text-section font-semibold tracking-tight">Label review</h2>
            {scan && <p lang="fr" className="mt-1 text-small text-muted-foreground">{scan.productName}</p>}
          </div>
          {scan && result?.extractionSource !== "fixture_fallback" && <span className={`status-label ${review[1]}`}>{review[0]}</span>}
        </div>
        {result && scan ? (
          <>
            <ExtractionLabel source={result.extractionSource} />
            <div className="grid grid-cols-1 divide-y md:grid-cols-2 md:divide-x md:divide-y-0">
              <LabelSection title="Ingredients" text={scan.ingredientsTextFr} matches={result.ingredientMatches} />
              <LabelSection title={<>Precautionary <span lang="fr">(« Peut contenir »)</span></>}
                text={scan.precautionaryTextFr} matches={result.precautionaryMatches} />
            </div>
            <dl className="grid grid-cols-1 gap-4 border-t px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <div>
                <dt className="mb-1 text-label text-muted-foreground">Conservation date</dt>
                <dd className="flex flex-wrap items-center gap-2 text-small">
                  <span className={`status-label ${scan.dateType === "UNKNOWN" ? "text-warning" : ""}`}>
                    <CalendarDays className="size-3.5" aria-hidden="true" /> {scan.dateType === "UNKNOWN" ? "Date type unknown" : scan.dateType}
                  </span>
                  {scan.expiryIsoDate ? <time className="numeric" dateTime={scan.expiryIsoDate}>{scan.expiryIsoDate}</time>
                    : <span className="text-muted-foreground">Date unreadable or absent</span>}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="mb-1 text-label text-muted-foreground">SHA-256 fingerprint</dt>
                <dd><code className="numeric text-small wrap-anywhere">{scan.imageSha256}</code></dd>
              </div>
            </dl>
            <LabelSignOff key={scan.id} result={result} operation={operation} onConfirm={(updated) => {
              setResult((current) => current?.scan.id === updated.id ? { ...current, scan: updated } : current)
            }} />
          </>
        ) : <EmptyResult>Run a fixture or upload a label to review allergen matches and date marking.</EmptyResult>}
      </section>
    </>
  )
}

function LabelSection({ title, text, matches }: { title: ReactNode; text: string | null; matches: AllergenMatchSpan[] }) {
  return (
    <div className="min-w-0 space-y-3 px-5 py-4">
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

function LabelSignOff({ result, operation, onConfirm }: {
  result: ScanResult
  operation: ReturnType<typeof useConsoleOperation>
  onConfirm: (scan: LabelScan) => void
}) {
  const { scan } = result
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

  if (scan.reviewStatus === "HUMAN_CONFIRMED") {
    return (
      <div className="space-y-2 border-t px-5 py-4">
        <p role="status" className="flex items-center gap-2 text-small text-success">
          <Check className="size-4" aria-hidden="true" /> Signed off by {scan.reviewerInitials}
        </p>
        <dl className="text-small">
          <dt>Confirmed allergens</dt>
          <dd className="mt-1 text-muted-foreground">
            {scan.matchedAllergens.length ? scan.matchedAllergens.map((allergen) => allergenLabels[allergen]).join(", ") : "None recorded"}
          </dd>
        </dl>
      </div>
    )
  }
  if (scan.reviewStatus !== "REVIEW_REQUIRED" || result.extractionSource === "fixture_fallback") return null

  return (
    <form onSubmit={confirm} className="space-y-4 border-t px-5 py-4">
      <div>
        <h3 className="text-body font-semibold">Operator sign-off</h3>
        <p className="mt-1 text-small text-muted-foreground">Verify the allergens and date against the label, then enter your initials.</p>
      </div>
      <fieldset className="min-w-0" disabled={disabled}>
        <legend className="mb-2 text-small">Confirmed allergens</legend>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 lg:grid-cols-5">
          {allergenOptions.map((allergen) => (
            <label key={allergen} className="flex min-w-0 items-center gap-2 text-small text-muted-foreground">
              <input type="checkbox" className="size-4 shrink-0 accent-precision" checked={allergens.includes(allergen)}
                onChange={(event) => setAllergens(event.target.checked ? [...allergens, allergen] : allergens.filter((entry) => entry !== allergen))} />
              {allergenLabels[allergen]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-4">
        <div className="grid gap-1.5 text-small">
          <label htmlFor="review-date-type">Date type</label>
          <select id="review-date-type" className="field" value={dateType} disabled={disabled}
            onChange={(event) => setDateType(event.target.value as AllergenExtraction["dateType"])}>
            <option value="DLC">DLC</option>
            <option value="DDM">DDM</option>
            <option value="UNKNOWN">Unknown</option>
          </select>
        </div>
        <label className="grid gap-1.5 text-small">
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
