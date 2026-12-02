"use client"

import { Hexagon, MoveUpRight } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"

import { apiRequest } from "@/lib/api"

const links = [
  { href: "/", label: "Overview", title: "Overview & GeoRadar" },
  { href: "/dashboard", label: "GeoRadar", title: "GeoRadar Console" },
  { href: "/rayonpulse", label: "RayonPulse", title: "RayonPulse AI" },
  { href: "/allergenscan", label: "AllergenScan", title: "AllergenScan FR" },
]

const healthLabels = {
  checking: ["Checking API", "text-muted-foreground"],
  online: ["API operational", "text-success"],
  offline: ["API unreachable", "text-danger"],
} as const

export function SiteNav() {
  const pathname = usePathname()
  const [health, setHealth] = useState<keyof typeof healthLabels>("checking")

  useEffect(() => {
    const active = new AbortController()
    let nextCheck: ReturnType<typeof setTimeout>

    async function check() {
      const signal = AbortSignal.any([active.signal, AbortSignal.timeout(8_000)])
      try {
        const result = await apiRequest<{ status: string }>("/health", { signal })
        if (!active.signal.aborted) setHealth(result.status === "ok" ? "online" : "offline")
      } catch {
        if (!active.signal.aborted) setHealth("offline")
      } finally {
        if (!active.signal.aborted) nextCheck = setTimeout(check, 30_000)
      }
    }

    void check()
    return () => {
      active.abort()
      clearTimeout(nextCheck)
    }
  }, [])

  const [label, tone] = healthLabels[health]

  return (
    <header className="site-header">
      <div className="site-frame site-bar">
        <Link href="/" className="site-home flex w-fit items-center gap-2.5 text-small font-semibold">
          <span className="relative grid size-7 shrink-0 place-items-center rounded-sm border bg-interactive text-precision">
            <Hexagon className="size-4" strokeWidth={1.5} aria-hidden="true" />
            <MoveUpRight className="absolute size-2" strokeWidth={2} aria-hidden="true" />
          </span>
          Systems Portfolio
        </Link>
        <nav aria-label="Main navigation" className="site-links">
          {links.map(({ href, label, title }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}
              aria-label={title} className="site-link">
              {href === "/" ? label : <>
                <span className="hidden lg:inline">{title}</span>
                <span className="lg:hidden">{label}</span>
              </>}
            </Link>
          ))}
        </nav>
        <span role="status" className="site-health flex items-center justify-end gap-2 text-label font-medium whitespace-nowrap">
          <span className={`health-dot ${tone}`} aria-hidden="true" />
          <span>{label}</span>
        </span>
      </div>
    </header>
  )
}
