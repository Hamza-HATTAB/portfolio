"use client"

import Link from "next/link"
import { formatDate, queryString } from "@/lib/api"
import { Status } from "../workbench/controls"
import { runLabels, type Metrics, type Point, type Series } from "./types"

export function Cohort({ metric }: { metric?: Metrics }) {
  return metric ? <dl className="metrics">
    <div><dt>Mentions</dt><dd>{metric.mentionRatePercent === null ? "—" : `${metric.mentionRatePercent.toLocaleString("fr-FR")} %`}</dd></div>
    <div><dt>Réponses sourcées</dt><dd>{metric.successful} / {metric.attempted}</dd></div>
    <div><dt>Marque citée dans le texte</dt><dd>{metric.brandHits} / {metric.successful}</dd></div>
  </dl> : null
}

export function VisibilityTrend({ series, points, brandId, scanBase, selected, onSelect }: {
  series: Series; points: Point[]; brandId: string; scanBase: string; selected?: string; onSelect: (id: string) => void
}) {
  const point = points.find(item => item.scanId === selected) ?? points.at(-1)
  const metric = point?.metrics.find(item => item.brandId === brandId)
  const width = Math.max(420, points.length * 48 + 60)
  const x = (index: number) => 47 + (points.length > 1 ? index / (points.length - 1) : 0.5) * (width - 72)
  const y = (rate: number) => 171 - rate * 1.48
  const brands = [series.comparisonSnapshot.primary, ...series.comparisonSnapshot.competitors]
  return <section className="geo-trend" aria-labelledby="trend-heading">
    <header><h2 id="trend-heading">Tendance des mentions</h2><p>{brands.map(brand => brand.name).join(" · ")}{series.comparisonSnapshot.requestedModel && ` / ${series.comparisonSnapshot.requestedModel}`}</p></header>
    {points.length ? <>
      <div className="chart-scroll">
        <svg viewBox={`0 0 ${width} 199`} style={{ minWidth: Math.min(width, 1100) }} aria-hidden="true">
          {[0, 25, 50, 75, 100].map(tick => <g key={tick}><path d={`M 44 ${y(tick)} H ${width - 12}`} /><text x={3} y={y(tick) + 4}>{tick} %</text></g>)}
          {brands.map((brand, brandIndex) => {
            const rates = points.map(item => item.metrics.find(row => row.brandId === brand.id)?.mentionRatePercent ?? null)
            return <g key={brand.id} className={brand.id === brandId ? "series selected-series" : "series"} style={{ strokeDasharray: brandIndex ? `${3 + brandIndex} 4` : undefined }}>
              {rates.map((rate, index) => {
                const previous = rates[index - 1]
                return rate !== null && <>
                  {previous != null && <line x1={x(index - 1)} x2={x(index)} y1={y(previous)} y2={y(rate)} />}
                  <circle cx={x(index)} cy={y(rate)} r={points[index].scanId === point?.scanId ? 6 : 4} />
                </>
              }).map((item, index) => <g key={points[index].scanId}>{item}</g>)}
            </g>
          })}
          {points.map((item, index) => {
            const rate = item.metrics.find(row => row.brandId === brandId)?.mentionRatePercent
            return <a key={item.scanId} href={`#point-${item.scanId}`} tabIndex={-1} onClick={event => { event.preventDefault(); onSelect(item.scanId) }}>
              <circle className="plot-hit" cx={x(index)} cy={rate == null ? 183 : y(rate)} r={15} />
              {rate == null && <text className="plot-empty" x={x(index)} y={187} textAnchor="middle">×</text>}
            </a>
          })}
        </svg>
      </div>
      <div className="trend-points" aria-label="Points de la tendance">
        {points.map(item => <button key={item.scanId} id={`point-${item.scanId}`} type="button" aria-pressed={point?.scanId === item.scanId}
          onClick={() => onSelect(item.scanId)}>{formatDate(item.createdAt, "Europe/Paris", true)}</button>)}
      </div>
      {point && <div className="trend-cohort">
        <Status tone={metric?.successful ? "ok" : "warning"}>{metric?.successful ? runLabels[point.status] ?? point.status : "Aucune réponse exploitable"}</Status>
        <Cohort metric={metric} />
        <Link className="button" href={`${scanBase}/${point.scanId}${queryString({ marque: brandId })}`}>Ouvrir les réponses</Link>
      </div>}
    </> : <p>Aucune analyse dans cette période.</p>}
  </section>
}
