"use client"

import type {
  computeMentionMetrics,
  CreateGeoScanInput,
  JsonLdValidationResult,
  VisiblePageFacts,
} from "@portfolio/contracts"
import { ArrowUpRight, Bot, Braces, Check, Copy, Crosshair, Play, Radar, RotateCw, TriangleAlert } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { API_URL, ApiError, apiErrorMessage, apiPost, apiRequest } from "@/lib/api"

const SCANS_PATH = "/georadar/scans"
const FIXTURE_PATH = "/georadar/fixture"
const steps = [
  { label: "Page facts", threshold: 20 },
  { label: "Prompt evaluation", threshold: 50 },
  { label: "JSON-LD validation", threshold: 80 },
  { label: "Complete", threshold: 100 },
]

interface ScanSample {
  id: string
  promptFr: string
  engine: string
  model: string
  groundedSearch: boolean
  brandMentioned: boolean
  citedUrls: string[]
  status: string
  sampledAt: string
}

interface GeoScan {
  id: string
  status: "RUNNING" | "COMPLETED" | "FAILED"
  createdAt: string
  mentions: ScanSample[]
  metrics: ReturnType<typeof computeMentionMetrics>
  siteAudit: { hasJsonLd: boolean; patchSnippet: string | null } | null
  visiblePageFacts: VisiblePageFacts
}

interface GeoFixture {
  allowlistedBrand: { name: string; domainUrl: string; verticalFr: string }
  fixedPromptsFr: string[]
  visiblePageFacts: VisiblePageFacts
}

interface ScanProgress {
  scanId: string
  step: string
  progress: number
  detail: string
}

interface JsonLdPatch {
  proposedJsonLd: string
  validation: JsonLdValidationResult
}

const sampleDate = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
})
const sampleTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC",
})

function waitForPoll(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel)
      resolve()
    }, 2_000)

    function cancel() {
      clearTimeout(timer)
      resolve()
    }

    if (signal.aborted) cancel()
    else signal.addEventListener("abort", cancel, { once: true })
  })
}

function readProgress(data: string, scanId: string): ScanProgress | undefined {
  try {
    const event: ScanProgress | null = JSON.parse(data)
    if (event?.scanId === scanId && typeof event.step === "string" &&
      Number.isFinite(event.progress) && event.progress >= 0 && event.progress <= 100 &&
      typeof event.detail === "string") return event
  } catch {
    // Ignore malformed SSE frames and keep polling the scan record.
  }
}

function readPatch(snippet: string | null | undefined): JsonLdPatch | undefined {
  if (!snippet) return
  try {
    const patch: JsonLdPatch | null = JSON.parse(snippet)
    if (typeof patch?.proposedJsonLd === "string" && typeof patch.validation?.valid === "boolean" &&
      Array.isArray(patch.validation.errors) && Array.isArray(patch.validation.evidenceMatched)) return patch
  } catch {
    // Older scan rows can lack a readable proposal.
  }
}

function Citation({ url }: { url: string }) {
  const parsed = URL.canParse(url) ? new URL(url) : null
  if (!parsed || !["http:", "https:"].includes(parsed.protocol)) return <span className="wrap-anywhere">{url}</span>

  return (
    <a className="inline-flex items-baseline gap-1 hover:underline" href={url}
      target="_blank" rel="noopener noreferrer" title={url}>
      <span className="wrap-anywhere">{parsed.host}{parsed.pathname === "/" ? "" : parsed.pathname}{parsed.search}{parsed.hash}</span>
      <ArrowUpRight className="size-3 shrink-0 self-center text-precision" aria-hidden="true" />
    </a>
  )
}

export function GeoRadarDashboard() {
  const [fixture, setFixture] = useState<GeoFixture>()
  const [scans, setScans] = useState<GeoScan[]>([])
  const [selectedScanId, setSelectedScanId] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState("")
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<ScanProgress>()
  const [scanError, setScanError] = useState("")
  const activeScan = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    async function loadScans() {
      for (let attempt = 0; attempt < 3 && !signal.aborted && !activeScan.current; attempt++) {
        try {
          const result = await apiRequest<GeoScan[]>(SCANS_PATH, { signal })
          if (!signal.aborted && !activeScan.current) setScans(result)
          break
        } catch (error) {
          if (signal.aborted || activeScan.current) break
          if ((error instanceof ApiError && error.status < 500) || attempt === 2) {
            setListError(apiErrorMessage(error))
            break
          }
          await waitForPoll(signal)
        }
      }
      if (!signal.aborted) setLoading(false)
    }
    void loadScans()

    void apiRequest<GeoFixture>(FIXTURE_PATH, { signal }).then((result) => {
      if (!signal.aborted) setFixture(result)
    }).catch(() => {
      // Run scan retries the fixture request when the API becomes available.
    })

    return () => controller.abort()
  }, [loadAttempt])

  useEffect(() => () => activeScan.current?.abort(), [])

  async function runScan() {
    if (activeScan.current) return
    const controller = new AbortController()
    const { signal } = controller
    activeScan.current = controller
    setRunning(true)
    setListError("")
    setScanError("")
    setProgress(undefined)
    let stream: EventSource | undefined
    let terminalEvent: ScanProgress | undefined

    try {
      const config = fixture ?? await apiRequest<GeoFixture>(FIXTURE_PATH, { signal })
      signal.throwIfAborted()
      setFixture(config)
      const input: CreateGeoScanInput = {
        brandName: config.allowlistedBrand.name,
        domainUrl: config.allowlistedBrand.domainUrl,
        verticalFr: config.allowlistedBrand.verticalFr,
        promptsFr: config.fixedPromptsFr,
      }
      const { scanId } = await apiPost<{ scanId: string; status: "RUNNING" }>(SCANS_PATH, input, signal)
      signal.throwIfAborted()

      const events = new EventSource(`${API_URL}${SCANS_PATH}/${encodeURIComponent(scanId)}/events`)
      stream = events
      signal.addEventListener("abort", () => events.close(), { once: true })
      events.onmessage = (message: MessageEvent<string>) => {
        const event = readProgress(message.data, scanId)
        if (!event || signal.aborted) return
        setProgress((previous) => previous && previous.progress > event.progress ? previous : event)
        if (event.progress === 100) {
          terminalEvent = event
          events.close()
        }
      }

      // The API's Subject can emit before EventSource connects. The persisted scan is authoritative.
      const deadline = AbortSignal.timeout(180_000)
      const pollingSignal = AbortSignal.any([signal, deadline])
      while (!pollingSignal.aborted) {
        let result: GeoScan[]
        try {
          result = await apiRequest<GeoScan[]>(SCANS_PATH, { signal: pollingSignal })
        } catch (error) {
          if (error instanceof ApiError && error.status < 500) throw error
          await waitForPoll(pollingSignal)
          continue
        }
        if (pollingSignal.aborted) break
        setScans(result)
        const scan = result.find((entry) => entry.id === scanId)
        if (scan?.status === "FAILED") {
          throw new Error(terminalEvent?.step === "error" ? terminalEvent.detail : "The scan failed on the API.")
        }
        if (scan?.status === "COMPLETED") {
          setSelectedScanId(scanId)
          setProgress({ scanId, step: "done", progress: 100, detail: terminalEvent?.detail ?? "Scan complete. Results refreshed." })
          return
        }
        await waitForPoll(pollingSignal)
      }
      signal.throwIfAborted()
      throw new Error("The scan is still pending. Refresh results to check its status.")
    } catch (error) {
      if (!signal.aborted) setScanError(apiErrorMessage(error))
    } finally {
      stream?.close()
      activeScan.current = null
      if (!signal.aborted) setRunning(false)
    }
  }

  function refresh() {
    setListError("")
    setScanError("")
    setSelectedScanId(undefined)
    setProgress(undefined)
    setLoading(true)
    setLoadAttempt((attempt) => attempt + 1)
  }

  const scan = scans.find((entry) => entry.id === selectedScanId && entry.status === "COMPLETED") ??
    scans.find((entry) => entry.status === "COMPLETED")
  const metrics = scan?.metrics
  const facts = scan?.visiblePageFacts ?? fixture?.visiblePageFacts
  const patch = readPatch(scan?.siteAudit?.patchSnippet)
  const jsonLdStatus = patch ? (patch.validation.valid ? "Validated" : "Review needed")
    : facts ? (facts.existingJsonLd.length ? "Present" : "Missing") : "—"
  const crawlers = Object.entries(facts?.aiBotsStatus ?? {})
  const successful = metrics?.successful ?? 0

  return (
    <main id="main-content" className="site-frame space-y-7 py-10 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-5 border-b pb-6">
        <div className="min-w-0">
          <p className="type-label mb-3 flex items-center gap-2 text-muted-foreground">
            <Radar className="size-4 text-precision" aria-hidden="true" /> AI search visibility
          </p>
          <h1 className="product-title">GeoRadar FR</h1>
          <p className="mt-3 text-body text-muted-foreground">Replay five French prompts for Maison Valmont and verify JSON-LD against visible page facts.</p>
        </div>
        <button type="button" className="action action-primary" onClick={runScan} disabled={running}>
          <Play className="size-4" aria-hidden="true" /> {running ? "Running scan…" : "Run scan"}
        </button>
      </header>

      <section aria-label="Scan progress" className="workspace px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-small">
          <p role="status">{progress?.detail ?? (running ? "Starting scan…" : "Ready to run a scan")}</p>
          <span className={`numeric ${progress?.step === "error" ? "text-danger" : "text-muted-foreground"}`}>{progress?.progress ?? 0}%</span>
        </div>
        <progress className="meter my-3" aria-label="Scan progress" max={100} value={progress?.progress ?? 0} />
        <ol className="grid grid-cols-2 gap-2 text-label text-muted-foreground sm:grid-cols-4">
          {steps.map(({ label, threshold }) => {
            const reached = (progress?.progress ?? 0) >= threshold && progress?.step !== "error"
            return <li key={label} className={`flex items-center gap-2 ${reached ? "text-foreground" : ""}`}>
              {reached ? <Check className="size-3.5 text-success" aria-hidden="true" />
                : <span className="step-indicator" aria-hidden="true" />}
              {label}
            </li>
          })}
        </ol>
      </section>

      {(listError || scanError) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3">
          <p role="alert" className="text-small text-danger">{scanError || `Could not load recent scans. ${listError}`}</p>
          <button type="button" className="action" onClick={refresh} disabled={running || loading}>
            <RotateCw className="size-4" aria-hidden="true" /> Refresh results
          </button>
        </div>
      )}

      <section aria-labelledby="telemetry-title">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="telemetry-title" className="text-section font-semibold tracking-tight">Scan telemetry</h2>
          {scan && <p className="text-label text-muted-foreground">
            Scan recorded <time className="numeric" dateTime={scan.createdAt}>{sampleDate.format(new Date(scan.createdAt))}, {sampleTime.format(new Date(scan.createdAt))} UTC</time>
          </p>}
        </div>
        <dl className="workspace telemetry-grid">
          <Metric title="Mention Rate" icon={Crosshair}>
            <span className="numeric block text-metric font-semibold">{successful ? `${metrics?.mentionRatePercent.toFixed(1)}%` : "—"}</span>
            {metrics && <span className="numeric block text-label text-muted-foreground">{metrics.brandHits} / {successful} successful samples</span>}
          </Metric>
          <Metric title="Provider Failures" icon={TriangleAlert}>
            <span className={`numeric block text-metric font-semibold ${metrics?.failedCount ? "text-warning" : ""}`}>{metrics?.failedCount ?? "—"}</span>
            {metrics && <span className="numeric block text-label text-muted-foreground">out of {metrics.attempted} attempts</span>}
          </Metric>
          <Metric title="JSON-LD Status" icon={Braces}>
            <span className="block text-section font-semibold">{jsonLdStatus}</span>
            {facts && <span className="block text-label text-muted-foreground">Existing markup {facts.existingJsonLd.length ? "present" : "missing"}</span>}
          </Metric>
          <Metric title="AI Crawlers" icon={Bot}>
            {crawlers.length ? <ul className="space-y-1">
              {crawlers.map(([bot, access]) => (
                <li key={bot} className="flex flex-wrap justify-between gap-x-2 text-label">
                  <span>{bot}</span>
                  <span className={access === "disallowed" ? "text-warning" : "text-muted-foreground"}>{access}</span>
                </li>
              ))}
            </ul> : "—"}
          </Metric>
        </dl>
      </section>

      <section className="workspace" aria-labelledby="samples-title">
        <div className="workspace-heading">
          <h2 id="samples-title" className="text-section font-semibold tracking-tight">Prompt matrix</h2>
          <p className="text-label text-muted-foreground">Saved provider replay / UTC</p>
        </div>
        <PromptMatrix key={scan?.id ?? "empty"} scan={scan} fixedPrompts={fixture?.fixedPromptsFr}
          empty={loading ? "Loading recent scan results…" : "Run a scan to load the five French prompt samples."} />
      </section>

      <section aria-labelledby="json-ld-title">
        <h2 id="json-ld-title" className="mb-3 text-section font-semibold tracking-tight">JSON-LD review</h2>
        {facts ? <JsonLdReview key={scan?.id ?? "fixture"} facts={facts} patch={patch} /> : (
          <p className="workspace p-5 text-small text-muted-foreground">
            {loading ? "Loading site audit…" : "Run a scan to review visible page facts and the JSON-LD proposal."}
          </p>
        )}
      </section>
    </main>
  )
}

function Metric({ title, icon: Icon, children }: {
  title: string
  icon: typeof Crosshair
  children: ReactNode
}) {
  return (
    <div className="min-w-0 space-y-2 px-5 py-4">
      <dt className="flex items-center gap-2 text-small text-muted-foreground">
        <Icon className="size-4 text-precision" aria-hidden="true" /> {title}
      </dt>
      <dd>{children}</dd>
    </div>
  )
}

const sampleFilters = [
  { id: "all", label: "All prompts" },
  { id: "hits", label: "Brand mentions" },
  { id: "misses", label: "No mention" },
  { id: "failed", label: "Provider failures" },
] as const

function PromptMatrix({ scan, fixedPrompts, empty }: { scan?: GeoScan; fixedPrompts?: string[]; empty: string }) {
  const [filter, setFilter] = useState<(typeof sampleFilters)[number]["id"]>("all")
  if (!scan) return <p className="px-5 py-8 text-small text-muted-foreground" role="status">{empty}</p>

  const { metrics, mentions } = scan
  const counts = [metrics.attempted, metrics.brandHits, metrics.successful - metrics.brandHits, metrics.failedCount]
  const selected = mentions.filter((sample) => {
    if (filter === "all") return true
    if (sample.status !== "ok") return filter === "failed"
    return sample.brandMentioned ? filter === "hits" : filter === "misses"
  })
  const ordered = fixedPrompts ? [...selected].sort((a, b) => fixedPrompts.indexOf(a.promptFr) - fixedPrompts.indexOf(b.promptFr)) : selected

  return (
    <>
      <div className="space-y-3 border-b px-5 py-4">
        <div className="flex flex-wrap justify-between gap-2 text-small">
          <p>Brand mentions across successful samples</p>
          <span className="numeric text-muted-foreground">{metrics.brandHits} / {metrics.successful}</span>
        </div>
        {metrics.successful > 0 ? (
          <button type="button" className="meter-control" aria-label="Filter to brand mentions"
            title="Filter to brand mentions" aria-pressed={filter === "hits"} aria-controls="prompt-matrix-table"
            onClick={() => setFilter(filter === "hits" ? "all" : "hits")}>
            <progress className="meter" aria-hidden="true" max={metrics.successful} value={metrics.brandHits} />
          </button>
        ) : <p className="text-label text-muted-foreground">No successful samples</p>}
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">Filter the prompt matrix</legend>
          {sampleFilters.map(({ id, label }, index) => (
            <button key={id} type="button" aria-pressed={filter === id} aria-controls="prompt-matrix-table" onClick={() => setFilter(id)}
              className={`status-label ${filter === id ? "border-precision" : "text-muted-foreground hover:text-foreground"}`}>
              {label} <span className="numeric">{counts[index]}</span>
            </button>
          ))}
        </fieldset>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Prompt sample table">
        <table id="prompt-matrix-table" className="data-table min-w-[770px]">
          <caption className="sr-only">French prompts and provider replay results</caption>
          <thead><tr>
            {["French prompt", "Provider / model", "Replay record (UTC)", "Result", "Cited URLs"].map((heading) => <th key={heading} scope="col">{heading}</th>)}
          </tr></thead>
          <tbody>
            {!ordered.length && <tr><td colSpan={5} className="text-muted-foreground">No samples match this filter.</td></tr>}
            {ordered.map((sample) => (
              <tr key={sample.id}>
                <th scope="row" lang="fr" className="w-[33%] font-medium">{sample.promptFr}</th>
                <td>
                  <span className="capitalize">{sample.engine}</span>
                  <span className="numeric block text-label text-muted-foreground">{sample.model}</span>
                  {sample.groundedSearch && <span className="text-label text-muted-foreground">Grounded search</span>}
                </td>
                <td>
                  <time className="numeric whitespace-nowrap" dateTime={sample.sampledAt}>
                    {sampleDate.format(new Date(sample.sampledAt))}
                    <span className="block text-label text-muted-foreground">{sampleTime.format(new Date(sample.sampledAt))}</span>
                  </time>
                </td>
                <td>
                  {sample.status !== "ok" ? <span className="status-label text-danger">Provider error</span>
                    : sample.brandMentioned ? <span className="status-label text-success"><Check className="size-3" aria-hidden="true" /> Mentioned</span>
                      : <span className="status-label text-muted-foreground">No mention</span>}
                </td>
                <td className="w-[24%]">
                  {sample.citedUrls.length ? <ul className="space-y-1 text-label">
                    {sample.citedUrls.map((url, index) => <li key={`${url}-${index}`}><Citation url={url} /></li>)}
                  </ul> : <span className="text-muted-foreground">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function formatProposal(proposal?: string) {
  if (!proposal) return
  try {
    return JSON.stringify(JSON.parse(proposal), null, 2)
  } catch {
    return proposal
  }
}

const jsonPunctuation = new Set(["", "{", "}", "[", "]"])

function normalizeLine(line: string) {
  return line.trim().replace(/,$/, "")
}

function JsonLdReview({ facts, patch }: { facts: VisiblePageFacts; patch?: JsonLdPatch }) {
  const [copyStatus, setCopyStatus] = useState("")
  const proposal = patch?.proposedJsonLd
  const proposed = formatProposal(proposal)
  const existing = facts.existingJsonLd.map((block) => JSON.stringify(block, null, 2)).join("\n\n")

  async function copyJsonLd() {
    if (!proposal) return
    try {
      await navigator.clipboard.writeText(proposal)
      setCopyStatus("JSON-LD copied.")
    } catch {
      setCopyStatus("Clipboard unavailable. Select the proposal to copy it.")
    }
  }

  return (
    <div className="workspace grid grid-cols-1 divide-y lg:grid-cols-[minmax(0,1fr)_minmax(0,2.25fr)] lg:divide-x lg:divide-y-0">
      <section aria-labelledby="facts-title" className="min-w-0 space-y-4 p-5">
        <h3 id="facts-title" className="text-body font-semibold">Visible page facts</h3>
        <div className="text-small"><Citation url={facts.url} /></div>
        <dl className="space-y-3 text-small">
          {[["Page title", facts.title], ["H1", facts.h1], ["Meta description", facts.metaDescription]].map(([label, value]) => (
            <div key={label}>
              <dt className="text-label text-muted-foreground">{label}</dt>
              <dd lang="fr" className="mt-0.5 wrap-anywhere">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="diff-title" className="min-w-0">
        <div className="workspace-heading">
          <h3 id="diff-title" className="text-body font-semibold">Existing vs Proposed JSON-LD</h3>
          <button type="button" className="action" onClick={copyJsonLd} disabled={!proposed}>
            <Copy className="size-4" aria-hidden="true" /> Copy JSON-LD
          </button>
        </div>
        <div className="grid grid-cols-1 gap-4 px-5 py-4 md:grid-cols-2">
          <CodePane title="Existing JSON-LD" code={existing} other={proposed} marker="−" placeholder="No JSON-LD found on the page." />
          <CodePane title="Proposed JSON-LD" code={proposed} other={existing} marker="+" placeholder="Run a scan to generate a proposal." />
        </div>
        <div className="space-y-2 border-t px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-small font-semibold">Evidence matched</h4>
            {patch && <span className={`status-label ${patch.validation.valid ? "text-success" : "text-danger"}`}>
              {patch.validation.valid ? "Validated" : "Validation failed"}
            </span>}
          </div>
          {patch?.validation.evidenceMatched.length ? (
            <ul className="space-y-1.5 text-small">
              {patch.validation.evidenceMatched.map((item) => <li key={item} className="flex items-baseline gap-2 wrap-anywhere">
                <Check className="size-3.5 shrink-0 self-center text-success" aria-hidden="true" /> {item}
              </li>)}
            </ul>
          ) : <p className="text-small text-muted-foreground">No matched evidence recorded.</p>}
          {!!patch?.validation.errors.length && <ul className="list-disc space-y-1 pl-4 text-small text-danger">
            {patch.validation.errors.map((error) => <li key={error}>{error}</li>)}
          </ul>}
          <p role="status" className={copyStatus ? "text-small text-muted-foreground" : "sr-only"}>{copyStatus}</p>
        </div>
      </section>
    </div>
  )
}

function CodePane({ title, code, other, marker, placeholder }: {
  title: string
  code?: string
  other?: string
  marker: "+" | "−"
  placeholder: string
}) {
  const sharedLines = new Set(other?.split("\n").map(normalizeLine))
  return (
    <div className="min-w-0 space-y-2">
      <h4 className="text-label font-medium text-muted-foreground">{title}</h4>
      {code ? <pre aria-label={title} tabIndex={0} className="diff-code numeric"><code>
        {code.split("\n").map((line, index) => {
          const field = normalizeLine(line)
          const changed = other !== undefined && !jsonPunctuation.has(field) && !sharedLines.has(field)
          return <span key={index} data-changed={changed} className="diff-line">
            <span aria-hidden="true" className="mr-2 inline-block w-2 select-none text-precision">{changed ? marker : " "}</span>{line}
          </span>
        })}
      </code></pre> : <p className="text-small text-muted-foreground">{placeholder}</p>}
    </div>
  )
}
