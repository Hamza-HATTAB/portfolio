"use client"

import { Activity } from "lucide-react"
import { useApiResource } from "@/hooks/use-api-resource"

export function OverviewTelemetry() {
  const scans = useApiResource<{ status: string }[]>("/georadar/scans", 30_000)
  const audits = useApiResource<{ id: string }[]>("/rayonpulse/audits", 30_000)
  const dishes = useApiResource<{ id: string }[]>("/allergenscan/dishes", 30_000)

  const metrics = [
    { label: "Recent completed scans", resource: scans, value: scans.data?.filter((scan) => scan.status === "COMPLETED").length },
    { label: "Recent shelf audits", resource: audits, value: audits.data?.length },
    { label: "Recent menu entries", resource: dishes, value: dishes.data?.length },
  ]

  return (
    <section className="overview-telemetry" aria-label="Live telemetry">
      <div className="telemetry-label"><Activity size={16} aria-hidden="true" /> Live telemetry</div>
      <dl>
        {metrics.map(({ label, value, resource }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="numeric">{resource.error ? "Unavailable" : value ?? "…"}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
