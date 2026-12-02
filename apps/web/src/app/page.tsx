import { ArrowDown, ArrowUpRight, Fingerprint, Radar, ScanBarcode } from "lucide-react"
import Link from "next/link"

import { OverviewTelemetry } from "@/components/overview-telemetry"

export default function Home() {
  return (
    <main id="main-content" className="site-frame overview">
      <section className="overview-hero" aria-labelledby="overview-title">
        <div className="overview-intro">
          <p className="type-label intro-label"><span aria-hidden="true" /> TypeScript operations portfolio</p>
          <h1 className="display-heading" id="overview-title">Deterministic AI<br className="desktop-break" /> Systems for<br className="desktop-break" /> French Operations</h1>
          <p className="hero-description">Measure AI search visibility, reconcile shelf prices, and review supplier labels with evidence an operator can inspect.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link className="action action-primary" href="/dashboard">Open GeoRadar <ArrowUpRight size={15} aria-hidden="true" /></Link>
            <a className="quiet-link" href="#systems">Explore systems <ArrowDown size={14} aria-hidden="true" /></a>
          </div>
        </div>
        <figure className="architecture">
          <figcaption><span>Verification pipeline</span><span className="numeric">TypeScript</span></figcaption>
          <svg viewBox="0 0 410 256" width="410" height="256" role="img" aria-label="Pages, shelf tags, and food labels turn into validated evidence and reviewable records">
            <defs>
              <pattern id="architecture-grid" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M18 0H0V18" className="architecture-grid" fill="none" /></pattern>
            </defs>
            <rect width="410" height="256" fill="url(#architecture-grid)" />
            <g fill="none" className="architecture-lines">
              <path d="M101 53h39l33 65H204M101 118h103M101 183h39l33-65" />
              <path d="M253 118h35l32-43h41M288 118l32 43h41" />
              <path d="M37 53h13m-13 65h13m-13 65h13M361 75h12m-12 86h12" />
            </g>
            <g className="architecture-node">
              <rect x="51" y="30" width="50" height="46" rx="4" /><rect x="51" y="95" width="50" height="46" rx="4" /><rect x="51" y="160" width="50" height="46" rx="4" />
              <rect x="204" y="87" width="49" height="62" rx="5" className="architecture-core" />
              <circle cx="361" cy="75" r="5" /><circle cx="361" cy="161" r="5" />
            </g>
            <g fill="none" stroke="currentColor" strokeWidth="1.2">
              <path d="M69 43h14v20H69zM72 48h8m-8 4h8m-8 4h5M66 111v13m4-13v13m5-13v13m5-13v13m4-13v13m3-13v13M69 175h14v16H69zM72 180h8m-8 4h8" />
              <path d="m223 111-6 7 6 7m11-14 6 7-6 7m-3-18-5 22" className="architecture-accent" />
            </g>
            <g className="architecture-text">
              <text x="76" y="226" textAnchor="middle">Inputs</text>
              <text x="229" y="168" textAnchor="middle">Rules</text>
              <text x="362" y="57" textAnchor="middle">Evidence</text>
              <text x="362" y="184" textAnchor="middle">Review</text>
            </g>
          </svg>
          <div className="architecture-caption numeric"><span>Schema validation</span><span>Operator review</span></div>
        </figure>
      </section>
      <OverviewTelemetry />
      <section className="overview-systems" id="systems" aria-labelledby="systems-heading">
        <h2 id="systems-heading">Systems</h2>
        <div className="system-grid">
          <Link className="system-module system-feature" href="/dashboard">
            <div className="module-top"><Radar size={19} aria-hidden="true" /><ArrowUpRight size={18} aria-hidden="true" /></div>
            <h3>GeoRadar FR</h3>
            <p>Measure brand mentions across five French prompts. Inspect cited URLs and validate proposed JSON-LD against visible page facts.</p>
            <div className="system-detail numeric"><span>TypeScript / LangGraph</span><span>Successful samples only</span></div>
          </Link>
          <Link className="system-module system-shelf" href="/rayonpulse">
            <div className="module-top"><ScanBarcode size={19} aria-hidden="true" /><ArrowUpRight size={18} aria-hidden="true" /></div>
            <h3>RayonPulse AI</h3>
            <p>Reconcile shelf tags against the catalog by EAN-13. Compute price differences in integer cents.</p>
          </Link>
          <Link className="system-module system-label" href="/allergenscan">
            <div className="module-top"><Fingerprint size={19} aria-hidden="true" /><ArrowUpRight size={18} aria-hidden="true" /></div>
            <h3>AllergenScan FR</h3>
            <p>Match EU Annex II terms, distinguish trace warnings, and require operator sign-off for menu entries.</p>
          </Link>
        </div>
      </section>
    </main>
  )
}
