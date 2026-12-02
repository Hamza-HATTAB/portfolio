"use client"

import { useState, type ReactNode } from "react"

export interface TrendRun {
  scanId: string
  createdAt: string
  mentionRatePercent: number
  brandHits: number
  successful: number
  attempted: number
}

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
const fullDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
})

const ticks = [100, 75, 50, 25, 0]
const top = 14
const plotHeight = 132
const chartWidth = 688

function failures(run: TrendRun) {
  return run.attempted - run.successful
}

export function MentionRateTrend({ runs, selectedId, onSelect, toolbar, children }: {
  runs: TrendRun[]
  selectedId?: string
  onSelect: (id: string) => void
  toolbar: ReactNode
  children?: ReactNode
}) {
  const [inspectedId, setInspectedId] = useState<string>()
  const selected = runs.find((run) => run.scanId === selectedId) ?? runs.at(-1)
  const inspected = runs.find((run) => run.scanId === inspectedId) ?? selected
  const maxFailures = Math.max(1, ...runs.map(failures))
  const points = runs.map((run, index) => ({
    x: runs.length === 1 ? 370 : 49 + index * (chartWidth - 70) / (runs.length - 1),
    y: top + plotHeight * (1 - run.mentionRatePercent / 100),
    run,
  }))

  return (
    <section className="trend-panel" aria-labelledby="trend-title">
      <div className="workspace-heading">
        <div>
          <h2 id="trend-title" className="section-heading">Mention rate trend</h2>
          <p className="text-label text-muted-foreground">Brand hits / successful samples per run</p>
        </div>
        {toolbar}
      </div>
      {children}
      {runs.length > 0 && (
        <>
          <div className="trend-plot" role="region" aria-label="Scrollable trend chart" tabIndex={0}>
            <svg viewBox={`0 0 ${chartWidth} 193`} className="trend-chart" onPointerLeave={() => setInspectedId(undefined)} role="img" aria-label="Mention rate percentage and failed provider samples over time">
              {ticks.map((tick) => {
                const y = top + plotHeight * (1 - tick / 100)
                return <g key={tick}>
                  <line className="trend-gridline" x1="42" x2="678" y1={y} y2={y} />
                  <text x="35" y={y + 3} textAnchor="end">{tick}%</text>
                </g>
              })}
              {points.map(({ x, y, run }, index) => {
                const next = points[index + 1]
                const active = inspected?.scanId === run.scanId
                const height = failures(run) / maxFailures * 23
                const showDate = index === 0 || index === points.length - 1 || (points.length <= 8 && index % 2 === 0)
                return <g key={run.scanId}>
                  {active && <line className="trend-cursor" x1={x} x2={x} y1={top} y2="173" />}
                  {run.successful > 0 && next && next.run.successful > 0 &&
                    <line className="trend-line" x1={x} x2={next.x} y1={y} y2={next.y} />}
                  {run.successful > 0 && <circle className="trend-point" data-active={active} cx={x} cy={y} r={active ? 4.5 : 3} />}
                  {height > 0 && <rect className="trend-failure" x={x - 3} y={174 - height} width="6" height={height} />}
                  {showDate && <text x={x} y="190" textAnchor={index === 0 && points.length > 1 ? "start" : index === points.length - 1 && points.length > 1 ? "end" : "middle"}>{date.format(new Date(run.createdAt))}</text>}
                  <rect className="trend-hit" x={x - 13} width="26" y={top} height="162" fill="transparent" onPointerEnter={() => setInspectedId(run.scanId)}>
                    <title>{fullDate.format(new Date(run.createdAt))} UTC: {run.brandHits} hits / {run.successful} successful samples, {failures(run)} failed</title>
                  </rect>
                </g>
              })}
            </svg>
          </div>
          {selected && inspected && <div className="trend-inspector">
            <label className="form-field">Run date (UTC)
              <select className="field numeric" value={selected.scanId} onChange={(event) => onSelect(event.target.value)}>
                {[...runs].reverse().map((run) => (
                  <option key={run.scanId} value={run.scanId}>{fullDate.format(new Date(run.createdAt))}</option>
                ))}
              </select>
            </label>
            <dl>
              <div><dt>Mention rate</dt><dd>{inspected.successful ? `${inspected.mentionRatePercent.toFixed(1)}%` : "—"}</dd></div>
              <div><dt>Hits / successful</dt><dd>{inspected.brandHits} / {inspected.successful}</dd></div>
              <div><dt><span className="failure-key" aria-hidden="true" /> Failures</dt><dd>{failures(inspected)}</dd></div>
            </dl>
          </div>}
        </>
      )}
    </section>
  )
}
