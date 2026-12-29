"use client"

import Link from "next/link"
import { useId } from "react"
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
  const chartId = useId()
  const gradientId = `trend-area-${chartId}`
  const point = points.find(item => item.scanId === selected) ?? points.at(-1)
  const metric = point?.metrics.find(item => item.brandId === brandId)
  const width = Math.max(420, points.length * 48 + 60)
  const x = (index: number) => 47 + (points.length > 1 ? index / (points.length - 1) : 0.5) * (width - 72)
  const y = (rate: number) => 171 - rate * 1.48
  const brands = [series.comparisonSnapshot.primary, ...series.comparisonSnapshot.competitors]
    .map((brand, index) => ({
      ...brand,
      active: brand.id === brandId,
      pattern: index === 0 ? "solid" : index === 1 ? "dashed" : "dotted",
      rates: points.map(item => item.metrics.find(row => row.brandId === brand.id)?.mentionRatePercent ?? null),
    }))
  const selectedIndex = points.findIndex(item => item.scanId === point?.scanId)
  const activeSeries = brands.find(brand => brand.active)
  const area = activeSeries?.rates.map((rate, index, rates) => {
    const previous = rates[index - 1]
    if (rate == null || previous == null) return ""
    return `M ${x(index - 1)} 171 V ${y(previous)} L ${x(index)} ${y(rate)} V 171 Z`
  }).join(" ")
  return <section className="geo-trend" aria-labelledby={chartId}>
    <header><h2 id={chartId}>Tendance des mentions</h2><ul className="trend-legend">{brands.map(brand => <li key={brand.id}>
      <svg width="24" height="10" aria-hidden="true">
        <line className="trend-stroke" data-pattern={brand.pattern} data-active={brand.active} x1="1" x2="23" y1="5" y2="5" />
      </svg>{brand.name}
    </li>)}</ul>{series.comparisonSnapshot.requestedModel && <p className="sampled">{series.comparisonSnapshot.requestedModel}</p>}</header>
    {points.length ? <>
      <div className="chart-scroll">
        <svg viewBox={`0 0 ${width} 207`} style={{ minWidth: Math.min(width, 1100) }} aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="23" y2="171" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="var(--accent)" stopOpacity="0.14" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map(tick => <g key={tick}><path className="trend-grid" d={`M 44 ${y(tick)} H ${width - 12}`} /><text x={3} y={y(tick) + 4}>{tick} %</text></g>)}
          {area?.trim() && <path d={area} fill={`url("#${gradientId}")`} />}
          {selectedIndex >= 0 && <line className="trend-crosshair" x1={x(selectedIndex)} x2={x(selectedIndex)} y1={23} y2={171} />}
          {brands.toSorted((left, right) => Number(left.active) - Number(right.active)).map(brand => <g key={brand.id} data-active={brand.active}>
            {brand.rates.map((rate, index) => {
              const previous = brand.rates[index - 1]
              const isSelected = brand.active && index === selectedIndex
              if (rate == null) return null
              return <g key={points[index].scanId}>
                {previous != null && <line className="trend-stroke" data-pattern={brand.pattern} data-active={brand.active}
                  x1={x(index - 1)} x2={x(index)} y1={y(previous)} y2={y(rate)} />}
                <circle className="trend-point" cx={x(index)} cy={y(rate)} r={3} />
                {isSelected && <circle className="trend-ring" cx={x(index)} cy={y(rate)} r={5} />}
              </g>
            })}
          </g>)}
          {points.map((item, index) => {
            const rate = item.metrics.find(row => row.brandId === brandId)?.mentionRatePercent
            return <a key={item.scanId} href={`#point-${item.scanId}`} tabIndex={-1} onClick={event => { event.preventDefault(); onSelect(item.scanId) }}>
              <circle className="plot-hit" cx={x(index)} cy={rate == null ? 187 : y(rate)} r={15} />
              {rate == null && <text className="plot-empty" x={x(index)} y={191} textAnchor="middle">N/D</text>}
            </a>
          })}
        </svg>
      </div>
      <div className="trend-points" aria-label="Points de la tendance">
        {points.map(item => <button key={item.scanId} id={`point-${item.scanId}`} type="button" aria-pressed={point?.scanId === item.scanId}
          onClick={() => onSelect(item.scanId)}>{formatDate(item.createdAt, "Europe/Paris", true)}</button>)}
      </div>
      {point && <div className="trend-cohort">
        <p className="sampled">{formatDate(point.createdAt, "Europe/Paris", true)}</p>
        <Status tone={metric?.successful ? "ok" : "warning"}>{metric?.successful ? runLabels[point.status] ?? point.status : "Aucune réponse exploitable"}</Status>
        <Cohort metric={metric} />
        <Link className="button" href={`${scanBase}/${point.scanId}${queryString({ marque: brandId })}`}>Ouvrir les réponses</Link>
      </div>}
    </> : <p>Aucune analyse dans cette période.</p>}
  </section>
}
