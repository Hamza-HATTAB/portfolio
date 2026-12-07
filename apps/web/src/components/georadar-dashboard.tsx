"use client"

import type {
  computeMentionMetrics,
  CreateGeoScanInput,
  JsonLdValidationResult,
  VisiblePageFacts,
} from "@portfolio/contracts"
import { ArrowUpRight, Bot, Braces, Check, Copy, Crosshair, Play, Radar, RotateCw, TriangleAlert } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { DownloadButton } from "@/components/download-button"
import { MentionRateTrend, type TrendRun } from "@/components/mention-rate-trend"
import { useApiResource } from "@/hooks/use-api-resource"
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
  const trends = useApiResource<TrendRun[]>("/georadar/trends")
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
      setProgress({ scanId, step: "queued", progress: 0, detail: "Scan queued" })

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
      if (!signal.aborted) {
        setRunning(false)
        trends.refresh()
      }
    }
  }

  function refresh() {
    setListError("")
    setScanError("")
    setSelectedScanId(undefined)
    setProgress(undefined)
    setLoading(true)
    setLoadAttempt((attempt) => attempt + 1)
    trends.refresh()
  }

  const scan = scans.find((entry) => entry.status === "COMPLETED" && (!selectedScanId || entry.id === selectedScanId))
  const metrics = scan?.metrics
  const facts = scan?.visiblePageFacts ?? fixture?.visiblePageFacts
  const patch = readPatch(scan?.siteAudit?.patchSnippet)
  const jsonLdStatus = patch ? (patch.validation.valid ? "Validated" : "Review needed")
    : facts ? (facts.existingJsonLd.length ? "Present" : "Missing") : "—"
  const crawlers = Object.entries(facts?.aiBotsStatus ?? {})
  const successful = metrics?.successful ?? 0
  const hasSelectedRecord = !selectedScanId || !!scan
  const reportId = selectedScanId ?? scan?.id
  const trendRuns = new Map(trends.data?.map((run) => [run.scanId, run]))
  for (const record of scans) {
    if (record.status !== "COMPLETED" || trendRuns.has(record.id)) continue
    const { brandHits, successful, attempted, mentionRatePercent } = record.metrics
    if (mentionRatePercent === null) continue
    trendRuns.set(record.id, { scanId: record.id, createdAt: record.createdAt, brandHits, successful, attempted, mentionRatePercent })
  }
  const recordedRuns = [...trendRuns.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-20)

  return (
    <main id="main-content" className="site-frame console-page geo-console">
      <header className="console-heading">
        <div className="min-w-0">
          <p className="type-label mb-3 flex items-center gap-2 text-muted-foreground">
            <Radar className="size-4 text-precision" aria-hidden="true" /> AI search visibility
          </p>
          <h1 className="product-title">GeoRadar FR</h1>
          <p className="mt-3 text-body text-muted-foreground">Track AI search mentions across five French prompts and verify structured data against page evidence.</p>
        </div>
        <div className="console-actions">
          <button type="button" className="action" aria-label="Refresh GeoRadar results" title="Refresh results" onClick={refresh} disabled={running || loading}>
            <RotateCw size={15} aria-hidden="true" />
          </button>
          <button type="button" className="action action-primary" onClick={runScan} disabled={running}>
            <Play size={15} aria-hidden="true" /> {running ? "Running scan…" : "Run scan"}
          </button>
        </div>
      </header>

      <section aria-label="Scan progress" className="progress-rail">
        <div className="flex flex-wrap items-center justify-between gap-2 text-small">
          <p role="status"><strong>Scan progress</strong><span className="rail-detail">{progress?.detail ?? (running ? "Starting scan…" : "Ready")}</span></p>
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

      <div className="geo-analysis">
        <MentionRateTrend runs={recordedRuns} selectedId={selectedScanId ?? scan?.id}
          onSelect={setSelectedScanId} toolbar={recordedRuns.length > 0 && <span className="mono-note">{recordedRuns.length} recorded {recordedRuns.length === 1 ? "run" : "runs"}</span>}>
          {trends.error ? <p className="section-message text-danger" role="alert">{trends.error}</p>
            : !recordedRuns.length && <p className="section-message text-muted-foreground" role="status">{trends.loading ? "Loading trend history…" : "Completed scans will appear in the trend."}</p>}
        </MentionRateTrend>
        <section className="run-summary" aria-labelledby="telemetry-title">
          <div className="workspace-heading">
            <div>
              <h2 id="telemetry-title" className="section-heading">Run snapshot</h2>
              {scan && <p className="text-label text-muted-foreground"><time className="numeric" dateTime={scan.createdAt}>{sampleDate.format(new Date(scan.createdAt))}, {sampleTime.format(new Date(scan.createdAt))} UTC</time></p>}
            </div>
          </div>
          {hasSelectedRecord ? <dl className="telemetry-grid">
            <Metric title="Mention Rate" icon={Crosshair}>
              <span className="numeric block text-metric font-semibold">{metrics?.mentionRatePercent != null ? `${metrics.mentionRatePercent.toFixed(1)}%` : "—"}</span>
              {metrics && <span className="numeric block text-label text-muted-foreground">{metrics.brandHits} / {successful} successful</span>}
            </Metric>
            <Metric title="Provider Failures" icon={TriangleAlert}>
              <span className={`numeric block text-metric font-semibold ${metrics?.failedCount ? "text-warning" : ""}`}>{metrics?.failedCount ?? "—"}</span>
              {metrics && <span className="numeric block text-label text-muted-foreground">out of {metrics.attempted} attempts</span>}
            </Metric>
            <Metric title="JSON-LD Status" icon={Braces}>
              <span className="block font-semibold">{jsonLdStatus}</span>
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
          </dl> : <p className="section-message text-muted-foreground">Details are available for recent completed runs.</p>}
          <div className="run-export">
            <DownloadButton key={reportId} path={reportId ? `${SCANS_PATH}/${encodeURIComponent(reportId)}/report` : undefined}
              filename={`georadar-${reportId ?? "audit"}.md`}>Export Markdown Audit Report</DownloadButton>
          </div>
        </section>
      </div>

      <section className="workspace" aria-labelledby="samples-title">
        <div className="workspace-heading">
          <h2 id="samples-title" className="text-section font-semibold tracking-tight">Prompt matrix</h2>
          <p className="text-label text-muted-foreground">Sample timestamps in UTC</p>
        </div>
        <PromptMatrix key={scan?.id ?? "empty"} scan={scan} fixedPrompts={fixture?.fixedPromptsFr}
          empty={loading ? "Loading recent scan results…" : hasSelectedRecord ? "Run a scan to load the five French prompt samples." : "Select a recent completed run to inspect its samples."} />
      </section>

      <section aria-labelledby="json-ld-title">
        <h2 id="json-ld-title" className="mb-3 text-section font-semibold tracking-tight">JSON-LD review</h2>
        {facts && hasSelectedRecord ? <JsonLdReview key={scan?.id ?? "fixture"} facts={facts} patch={patch} /> : (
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
  const [provider, setProvider] = useState("")
  const [grounding, setGrounding] = useState("")
  if (!scan) return <p className="px-5 py-8 text-small text-muted-foreground" role="status">{empty}</p>

  const { metrics, mentions } = scan
  const counts = [metrics.attempted, metrics.brandHits, metrics.successful - metrics.brandHits, metrics.failedCount]
  const providers = [...new Set(mentions.map((sample) => sample.engine))].sort()
  const selected = mentions.filter((sample) => {
    if (provider && sample.engine !== provider) return false
    if (grounding && sample.groundedSearch !== (grounding === "grounded")) return false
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
        <div className="matrix-filters">
          <div className="form-field"><label htmlFor="prompt-provider">Provider</label>
            <select id="prompt-provider" className="field" value={provider} onChange={(event) => setProvider(event.target.value)}>
              <option value="">All providers</option>
              {providers.map((engine) => <option key={engine} value={engine}>{engine}</option>)}
            </select>
          </div>
          <div className="form-field"><label htmlFor="prompt-grounding">Grounding</label>
            <select id="prompt-grounding" className="field" value={grounding} onChange={(event) => setGrounding(event.target.value)}>
              <option value="">All grounding modes</option>
              <option value="grounded">Grounded search</option>
              <option value="standard">Standard</option>
            </select>
          </div>
        </div>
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
          <caption className="sr-only">French prompts and provider results</caption>
          <thead><tr>
            {["French prompt", "Provider / model", "Timestamp (UTC)", "Result", "Cited URLs"].map((heading) => <th key={heading} scope="col">{heading}</th>)}
          </tr></thead>
          <tbody>
            {!ordered.length && <tr><td colSpan={5} className="text-muted-foreground">No samples match this filter.</td></tr>}
            {ordered.map((sample) => (
              <tr key={sample.id}>
                <th scope="row" lang="fr" className="w-[33%] font-medium">{sample.promptFr}</th>
                <td>
                  <span className="capitalize">{sample.engine}</span>
                  <span className="numeric block text-label text-muted-foreground">{sample.model}</span>
                  <span className="text-label text-muted-foreground">{sample.groundedSearch ? "Grounded search" : "Standard"}</span>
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

function changedCodeLines(existing: string[], proposed: string[]) {
  const matches = Array.from({ length: existing.length + 1 }, () => new Uint32Array(proposed.length + 1))
  const left = existing.map((line) => line.trimEnd())
  const right = proposed.map((line) => line.trimEnd())
  for (let a = left.length - 1; a >= 0; a--) {
    for (let b = right.length - 1; b >= 0; b--) {
      matches[a][b] = left[a] === right[b] ? 1 + matches[a + 1][b + 1] : Math.max(matches[a + 1][b], matches[a][b + 1])
    }
  }

  const removed = new Set(left.keys())
  const added = new Set(right.keys())
  let a = 0
  let b = 0
  while (a < left.length && b < right.length) {
    if (left[a] === right[b]) {
      removed.delete(a++)
      added.delete(b++)
    } else if (matches[a + 1][b] >= matches[a][b + 1]) {
      a++
    } else {
      b++
    }
  }
  return { added, removed }
}

function JsonLdReview({ facts, patch }: { facts: VisiblePageFacts; patch?: JsonLdPatch }) {
  const [copyStatus, setCopyStatus] = useState("")
  const proposal = patch?.proposedJsonLd
  const proposed = formatProposal(proposal)
  const existing = facts.existingJsonLd.map((block) => JSON.stringify(block, null, 2)).join("\n\n")
  const existingLines = existing ? existing.split("\n") : []
  const proposedLines = proposed ? proposed.split("\n") : []
  const changes = proposed ? changedCodeLines(existingLines, proposedLines) : undefined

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
          <CodePane title="Existing JSON-LD" lines={existingLines} changes={changes?.removed} marker="−" placeholder="No JSON-LD found on the page." />
          <CodePane title="Proposed JSON-LD" lines={proposedLines} changes={changes?.added} marker="+" placeholder="Run a scan to generate a proposal." />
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

function CodePane({ title, lines, changes, marker, placeholder }: {
  title: string
  lines: string[]
  changes?: Set<number>
  marker: "+" | "−"
  placeholder: string
}) {
  return (
    <div className="min-w-0 space-y-2">
      <h4 className="text-label font-medium text-muted-foreground">{title}</h4>
      {lines.length ? <pre aria-label={title} tabIndex={0} className="diff-code numeric"><code>
        {lines.map((line, index) => {
          const changed = changes?.has(index)
          return <span key={index} data-change={changed ? (marker === "+" ? "added" : "removed") : undefined} className="diff-line">
            <span aria-hidden="true" className="diff-marker mr-2 inline-block w-2 select-none">{changed ? marker : " "}</span>{line}
          </span>
        })}
      </code></pre> : <p className="text-small text-muted-foreground">{placeholder}</p>}
    </div>
  )
}
