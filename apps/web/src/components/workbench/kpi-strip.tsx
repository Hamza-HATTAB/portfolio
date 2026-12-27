import type { ReactNode } from "react"

export function KpiStrip({ metrics, label = "Indicateurs" }: {
  metrics: { label: string; value: ReactNode }[]; label?: string
}) {
  return <dl className="kpi-strip" aria-label={label}>
    {metrics.map(metric => <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>)}
  </dl>
}
