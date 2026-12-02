"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import { apiRequest } from "@/lib/api"

const links = [
  { href: "/", label: "Overview" },
  { href: "/dashboard", label: "GeoRadar FR" },
  { href: "/rayonpulse", label: "RayonPulse AI" },
  { href: "/allergenscan", label: "AllergenScan FR" },
]

const healthLabels = {
  checking: "Checking API",
  online: "API operational",
  offline: "API unreachable",
}

export function SiteNav() {
  const pathname = usePathname()
  const navigation = useRef<HTMLElement>(null)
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

  useEffect(() => {
    const nav = navigation.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !active) return
    const navBounds = nav.getBoundingClientRect()
    const linkBounds = active.getBoundingClientRect()
    if (linkBounds.right > navBounds.right) nav.scrollLeft += linkBounds.right - navBounds.right
    if (linkBounds.left < navBounds.left) nav.scrollLeft += linkBounds.left - navBounds.left
  }, [pathname])

  return (
    <header className="site-header">
      <div className="site-frame site-bar">
        <Link href="/" className="site-home" aria-label="Fieldwork Systems overview">
          <svg viewBox="0 0 26 26" width="26" height="26" fill="none" aria-hidden="true">
            <path d="M13 2 24 8v10l-11 6L2 18V8L13 2Z" stroke="currentColor" strokeWidth="1.4" />
            <path d="m2 8 11 6 11-6M13 14v10M7.5 5l11 6v5.5" stroke="currentColor" strokeWidth="1.4" />
          </svg>
          <span className="site-wordmark">Fieldwork<span className="site-wordmark-detail"> Systems</span></span>
        </Link>
        <nav ref={navigation} aria-label="Main navigation" className="site-links">
          {links.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className="site-link">
              {label}
            </Link>
          ))}
        </nav>
        <span role="status" className="site-health" data-health={health}>
          <span className="health-dot" aria-hidden="true" />
          <span className="site-health-label">{healthLabels[health]}</span>
        </span>
      </div>
    </header>
  )
}
