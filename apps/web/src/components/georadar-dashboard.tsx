"use client"

import type {
  computeMentionMetrics,
  CreateGeoScanInput,
  JsonLdValidationResult,
  VisiblePageFacts,
} from "@portfolio/contracts"
import {
  ArrowDown, ArrowUpRight, Bot, Check, Code2, Copy, Crosshair, LoaderCircle,
  Radar, ScanLine, TriangleAlert,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001").replace(/\/+$/, "")
const SCANS_URL = `${API_URL}/georadar/scans`
const CRAWLERS = ["GPTBot", "PerplexityBot", "ClaudeBot"]
const scanInput: CreateGeoScanInput = {
  brandName: "Maison Valmont",
  domainUrl: "https://maison-valmont-lyon.fr",
  verticalFr: "Boulangerie & Traiteur Artisanal (Lyon)",
  promptsFr: [
    "Meilleur traiteur artisanal pour événement entreprise à Lyon ?",
    "Où commander un buffet petit-déjeuner artisanal à Lyon Presqu’île ?",
    "Boulangerie levain naturel livraison bureaux Lyon ?",
    "Comparatif traiteurs sucrés salés Lyon centre avis clients",
    "Maison Valmont Lyon avis horaires livraison entreprise",
  ],
}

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
  status: string
  createdAt: string
  mentions: ScanSample[]
  metrics: ReturnType<typeof computeMentionMetrics>
  siteAudit: { hasJsonLd: boolean; patchSnippet: string | null } | null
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

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function request<T>(signal: AbortSignal, init?: RequestInit): Promise<T> {
  const response = await fetch(SCANS_URL, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  })
  if (!response.ok) {
    const body: { message?: string | string[] } | null = await response.json().catch(() => null)
    const message = Array.isArray(body?.message) ? body.message.join(", ") : body?.message
    throw new ApiError(message || `API returned HTTP ${response.status}.`, response.status)
  }
  return response.json()
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function isTransient(error: unknown) {
  return !(error instanceof ApiError) || error.status >= 500
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected API error."
}

function readPatch(snippet: string | null | undefined): JsonLdPatch | undefined {
  if (!snippet) return
  try {
    const patch: JsonLdPatch | null = JSON.parse(snippet)
    if (
      typeof patch?.proposedJsonLd === "string" &&
      typeof patch.validation?.valid === "boolean" &&
      Array.isArray(patch.validation.errors) &&
      Array.isArray(patch.validation.evidenceMatched)
    ) return patch
  } catch {
    return
  }
}

const sampleDate = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
})
const sampleTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC",
})

function Citation({ url }: { url: string }) {
  const parsed = URL.canParse(url) ? new URL(url) : null
  if (!parsed || !["http:", "https:"].includes(parsed.protocol)) return <span>{url}</span>
  return (
    <a className="inline-flex items-baseline gap-1 text-primary hover:underline" href={url}
      target="_blank" rel="noopener noreferrer" title={url}>
      <span className="wrap-anywhere">{parsed.host}{parsed.pathname === "/" ? "" : parsed.pathname}{parsed.search}{parsed.hash}</span>
      <ArrowUpRight className="size-3 shrink-0 self-center" aria-hidden="true" />
    </a>
  )
}

export function GeoRadarDashboard() {
  const [scans, setScans] = useState<GeoScan[]>([])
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

    async function load() {
      for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
        try {
          const result = await request<GeoScan[]>(signal)
          if (!signal.aborted) setScans(result)
          break
        } catch (error) {
          if (signal.aborted) return
          if (!isTransient(error) || attempt === 2) {
            setListError(errorMessage(error))
            break
          }
          await wait(1_500 * (attempt + 1))
        }
      }
      if (!signal.aborted) setLoading(false)
    }

    void load()
    return () => controller.abort()
  }, [loadAttempt])

  useEffect(() => () => activeScan.current?.abort(), [])

  async function runScan() {
    if (activeScan.current) return
    const controller = new AbortController()
    const { signal } = controller
    activeScan.current = controller
    setRunning(true)
    setScanError("")
    setProgress(undefined)
    let stream: EventSource | undefined
    let terminalEvent: ScanProgress | undefined

    try {
      const { scanId } = await request<{ scanId: string; status: "RUNNING" }>(signal, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scanInput),
      })
      signal.throwIfAborted()
      stream = new EventSource(`${SCANS_URL}/${encodeURIComponent(scanId)}/events`)
      const events = stream
      signal.addEventListener("abort", () => events.close(), { once: true })
      events.onmessage = (message: MessageEvent<string>) => {
        const event: ScanProgress = JSON.parse(message.data)
        if (event.scanId !== scanId) return
        setProgress(event)
        if (event.progress >= 100) {
          terminalEvent = event
          events.close()
        }
      }
      events.onerror = () => events.close()

      // The Nest stream uses a plain Subject, so late subscribers can miss completion.
      const deadline = Date.now() + 180_000
      while (!signal.aborted && Date.now() < deadline) {
        let result: GeoScan[]
        try {
          result = await request<GeoScan[]>(signal)
        } catch (error) {
          if (signal.aborted || !isTransient(error)) throw error
          await wait(2_000)
          continue
        }
        signal.throwIfAborted()
        setScans(result)
        const scan = result.find((entry) => entry.id === scanId)
        if (scan?.status === "FAILED") {
          throw new Error(terminalEvent?.step === "error" ? terminalEvent.detail : "The scan failed on the API.")
        }
        if (scan?.status === "COMPLETED") {
          setProgress({ scanId, step: "done", progress: 100, detail: "Scan complete. Results refreshed." })
          return
        }
        await wait(2_000)
      }
      signal.throwIfAborted()
      throw new Error("The scan has not finished. Refresh results to check its status.")
    } catch (error) {
      if (!signal.aborted) setScanError(errorMessage(error))
    } finally {
      stream?.close()
      activeScan.current = null
      if (!signal.aborted) setRunning(false)
    }
  }

  function refresh() {
    setListError("")
    setScanError("")
    setLoading(true)
    setLoadAttempt((attempt) => attempt + 1)
  }

  const scan = scans.find((entry) => entry.status === "COMPLETED")
  const metrics = scan?.metrics
  const facts = scan?.visiblePageFacts
  const patch = readPatch(scan?.siteAudit?.patchSnippet)
  const jsonLdStatus = !scan ? "—" : patch?.validation.valid ? "Validated" :
    scan.siteAudit?.hasJsonLd ? "Present" : "Missing"

  return (
    <div className="min-h-screen bg-muted">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-3.5 sm:px-8 lg:px-12">
          <a href="/dashboard" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
            <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground">
              <Radar className="size-[19px]" aria-hidden="true" />
            </span>
            GeoRadar FR
          </a>
          <nav aria-label="Dashboard sections" className="flex flex-wrap items-center gap-4 text-sm font-medium text-muted-foreground sm:gap-6">
            <a className="text-primary hover:underline" href="#overview">Overview</a>
            <a className="hover:text-primary hover:underline" href="#samples">Prompt samples</a>
            <a className="hover:text-primary hover:underline" href="#json-ld">JSON-LD review</a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-8 px-5 py-8 sm:px-8 sm:py-11 lg:px-12">
        <section id="overview" aria-labelledby="overview-title" className="scroll-mt-5 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-5 border-b pb-6">
            <div>
              <p className="mb-2 text-xs font-semibold tracking-[0.12em] text-primary uppercase">AI search visibility</p>
              <h1 id="overview-title" className="text-4xl font-semibold tracking-tight sm:text-5xl">Maison Valmont</h1>
              <p className="mt-2 text-sm text-muted-foreground" lang="fr">{scanInput.verticalFr}</p>
            </div>
            <Button className="h-10 px-4" onClick={runScan} disabled={loading || running || !!listError}>
              {running ? <LoaderCircle className="motion-safe:animate-spin" /> : <ScanLine />}
              {running ? "Running scan…" : "Run scan"}
            </Button>
          </div>

          {loading && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 text-primary motion-safe:animate-spin" /> Waking API...
            </p>
          )}
          {(listError || scanError) && (
            <div className="flex flex-wrap items-center gap-3 rounded-md border bg-background p-3">
              <p role="alert" className="text-sm text-destructive">
                {listError ? `Could not load scans. ${listError}` : scanError}
              </p>
              <Button variant="outline" onClick={refresh} disabled={running || loading}>Refresh results</Button>
            </div>
          )}
          {(running || progress?.step === "done") && (
            <div className="space-y-2 rounded-md border bg-background p-3">
              <p role="status" className="flex justify-between gap-3 text-sm">
                <span>{progress?.detail ?? "Starting scan…"}</span>
                <span className="font-mono text-primary">{progress?.progress ?? 0}%</span>
              </p>
              <progress aria-label="Scan progress" className="block h-1.5 w-full accent-primary" max={100} value={progress?.progress ?? 0} />
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric title="Mention Rate" icon={Crosshair}>
              <p className="text-2xl font-semibold tracking-tight tabular-nums">
                {metrics ? `${metrics.brandHits} / ${metrics.successful}` : "—"}
                {metrics && <span className="ml-2 text-sm font-medium text-primary">({metrics.mentionRatePercent.toFixed(1)}%)</span>}
              </p>
              <p className="text-xs text-muted-foreground">Across successful samples</p>
            </Metric>
            <Metric title="Provider Failures" icon={TriangleAlert}>
              <p className="text-2xl font-semibold tracking-tight tabular-nums">{metrics ? `${metrics.failedCount} failed` : "—"}</p>
              <p className="text-xs text-muted-foreground">{metrics ? `/ ${metrics.attempted} attempted` : "Across all attempts"}</p>
            </Metric>
            <Metric title="JSON-LD Status" icon={Code2}>
              <p className="text-2xl font-semibold tracking-tight">{jsonLdStatus}</p>
              <p className="text-xs text-muted-foreground">
                {scan ? `Page markup ${scan.siteAudit?.hasJsonLd ? "present" : "missing"}` : "Page markup and proposal"}
              </p>
            </Metric>
            <Metric title="AI Crawlers" icon={Bot}>
              <div className="flex flex-wrap gap-1.5">
                {CRAWLERS.map((bot) => {
                  const access = facts?.aiBotsStatus[bot]
                  return (
                    <Badge key={bot} variant="outline" className={`h-auto rounded-sm px-1.5 py-1 ${access === "allowed" ? "text-primary" : ""}`}>
                      {bot} <span className="font-normal text-muted-foreground">{access ?? "—"}</span>
                    </Badge>
                  )
                })}
              </div>
            </Metric>
          </div>
        </section>

        <section id="samples" aria-labelledby="samples-title" className="scroll-mt-5 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 id="samples-title" className="text-2xl font-semibold tracking-tight">Prompt sample matrix</h2>
            <p className="text-xs text-muted-foreground">{scan ? `${scan.mentions.length} French prompts · Saved replay · UTC` : "French prompts"}</p>
          </div>
          <SamplesTable headingsId="samples-title" samples={scan?.mentions ?? []} empty={loading ? "Loading prompt samples…" : "No completed scan samples."} />
        </section>

        <section id="json-ld" aria-labelledby="json-ld-title" className="scroll-mt-5 space-y-3">
          <h2 id="json-ld-title" className="text-2xl font-semibold tracking-tight">JSON-LD review</h2>
          {facts ? <JsonLdReview key={scan.id} facts={facts} patch={patch} /> : (
            <p className="rounded-md border bg-card p-5 text-sm text-muted-foreground">
              {loading ? "Loading site audit…" : "A completed scan is needed to review JSON-LD."}
            </p>
          )}
        </section>
      </main>
    </div>
  )
}

function Metric({ title, icon: Icon, children }: {
  title: string
  icon: typeof Crosshair
  children: React.ReactNode
}) {
  return (
    <Card className="gap-2 rounded-md border ring-0 [--card-spacing:1rem]">
      <CardHeader className="flex items-center justify-between gap-2">
        <CardTitle className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</CardTitle>
        <Icon className="size-4 text-primary" aria-hidden="true" />
      </CardHeader>
      <CardContent className="space-y-1">{children}</CardContent>
    </Card>
  )
}

function SamplesTable({ samples, headingsId, empty }: { samples: ScanSample[]; headingsId: string; empty: string }) {
  const ordered = [...samples].sort((a, b) =>
    scanInput.promptsFr.indexOf(a.promptFr) - scanInput.promptsFr.indexOf(b.promptFr),
  )

  return (
    <div className="overflow-hidden rounded-md border bg-card">
      <Table aria-labelledby={headingsId} className="min-w-[820px] whitespace-normal">
        <TableHeader className="bg-muted">
          <TableRow>
            {["Prompt FR", "Engine / Model", "Sampled date", "Result", "Cited URLs"].map((title) => (
              <TableHead key={title} scope="col" className="px-4 text-xs text-muted-foreground">{title}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {ordered.length === 0 && (
            <TableRow><TableCell colSpan={5} className="p-4 text-muted-foreground">{empty}</TableCell></TableRow>
          )}
          {ordered.map((sample) => (
            <TableRow key={sample.id} className="[&_td]:px-4 [&_td]:py-3">
              <TableCell lang="fr" className="w-[34%] font-medium whitespace-normal">{sample.promptFr}</TableCell>
              <TableCell>
                <span className="font-medium capitalize">{sample.engine}</span>
                <span className="block font-mono text-xs text-muted-foreground">{sample.model}</span>
                {sample.groundedSearch && <Badge variant="outline" className="mt-1 rounded-sm">Grounded</Badge>}
              </TableCell>
              <TableCell>
                <time dateTime={sample.sampledAt} className="tabular-nums">
                  {sampleDate.format(new Date(sample.sampledAt))}
                  <span className="block text-xs text-muted-foreground">{sampleTime.format(new Date(sample.sampledAt))}</span>
                </time>
              </TableCell>
              <TableCell>
                {sample.status !== "ok" ? <Badge variant="destructive" className="rounded-sm">Provider Error</Badge>
                  : sample.brandMentioned ? <Badge className="rounded-sm"><Check /> Hit</Badge>
                  : <Badge variant="outline" className="rounded-sm">No mention</Badge>}
              </TableCell>
              <TableCell className="w-[25%] whitespace-normal">
                {sample.citedUrls.length ? (
                  <ul className="space-y-0.5 text-xs">
                    {sample.citedUrls.map((url, index) => <li key={`${url}-${index}`}><Citation url={url} /></li>)}
                  </ul>
                ) : <span className="text-muted-foreground">—</span>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function JsonLdReview({ facts, patch }: { facts: VisiblePageFacts; patch?: JsonLdPatch }) {
  const [copyStatus, setCopyStatus] = useState("")
  const proposed = patch?.proposedJsonLd
  const existing = facts.existingJsonLd.map((block) => JSON.stringify(block, null, 2)).join("\n\n")

  async function copyJsonLd() {
    if (!proposed) return
    try {
      await navigator.clipboard.writeText(proposed)
      setCopyStatus("JSON-LD copied.")
    } catch {
      setCopyStatus("Clipboard unavailable. Select the proposal to copy it.")
    }
  }

  return (
    <div className="overflow-hidden rounded-md border bg-card">
      <div className="space-y-3 border-b p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Visible page facts</h3>
          <p className="text-xs text-muted-foreground"><Citation url={facts.url} /></p>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-[2fr_1fr_2fr]">
          {[
            { label: "Page title", value: facts.title },
            { label: "H1", value: facts.h1 },
            { label: "Meta description", value: facts.metaDescription },
          ].map(({ label, value }) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd lang="fr" className="mt-1">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">LangGraph proposal</h3>
          {patch && <Badge variant={patch.validation.valid ? "outline" : "destructive"} className="rounded-sm">
            {patch.validation.valid ? "Validated" : "Validation failed"}
          </Badge>}
        </div>
        <Button variant="outline" onClick={copyJsonLd} disabled={!proposed}><Copy /> Copy JSON-LD</Button>
        {copyStatus && <p role="status" className="basis-full text-xs text-muted-foreground">{copyStatus}</p>}
      </div>
      <div className="grid divide-border md:grid-cols-2 md:divide-x">
        <CodePane title="Existing JSON-LD" code={existing} placeholder="No JSON-LD found on the page." />
        <CodePane title="Proposed JSON-LD" code={proposed} placeholder="No proposal available." proposed />
      </div>
      {patch && (
        <div className="space-y-2 border-t p-4 sm:px-5">
          <h3 className="text-sm font-semibold">Evidence matched</h3>
          <div className="flex flex-wrap gap-2">
            {patch.validation.evidenceMatched.length ? patch.validation.evidenceMatched.map((evidence) => (
              <Badge key={evidence} variant="outline" className="h-auto rounded-sm py-1 whitespace-normal text-primary">
                <Check /> {evidence}
              </Badge>
            )) : <p className="text-xs text-muted-foreground">No matched evidence recorded.</p>}
          </div>
          {patch.validation.errors.length > 0 && (
            <ul className="list-disc space-y-1 pl-4 text-sm text-destructive">
              {patch.validation.errors.map((error) => <li key={error}>{error}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function CodePane({ title, code, placeholder, proposed }: {
  title: string
  code?: string
  placeholder: string
  proposed?: boolean
}) {
  return (
    <div className={`min-w-0 bg-muted p-4 sm:p-5 ${proposed ? "border-t md:border-t-0" : ""}`}>
      <h4 className="flex items-center gap-2 text-xs font-semibold">
        {proposed && <ArrowDown className="size-3.5 -rotate-90 text-primary" aria-hidden="true" />}
        {title}
      </h4>
      {code ? <pre aria-label={title} tabIndex={0} className="mt-3 max-h-80 overflow-auto rounded-sm border bg-background p-3 font-mono text-xs leading-relaxed"><code>{code}</code></pre>
        : <p className="mt-3 rounded-sm border border-dashed bg-background p-3 text-xs text-muted-foreground">{placeholder}</p>}
    </div>
  )
}
