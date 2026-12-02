import { ArrowRight, ArrowUpRight, Braces, FileScan, Fingerprint, GitBranch, Radar, ScanBarcode, ShieldCheck } from "lucide-react"
import Link from "next/link"

const stages = [
  { icon: FileScan, name: "Extract evidence", detail: "Page facts, shelf tags, and label text" },
  { icon: Braces, name: "Verify in TypeScript", detail: "Schema checks, integer cents, and allergen matching" },
  { icon: ShieldCheck, name: "Review the result", detail: "JSON-LD evidence or recorded operator sign-off" },
]

const systems = [
  {
    name: "GeoRadar FR", href: "/dashboard", icon: Radar, area: "AI search visibility",
    description: "Replay five French prompts, stream scan progress with @Sse(), and review LangGraph’s evidence-checked JSON-LD proposal.",
  },
  {
    name: "RayonPulse AI", href: "/rayonpulse", icon: ScanBarcode, area: "Retail shelf audits",
    description: "Compare photographed shelf tags with the catalog in integer cents, then record an operator’s confirmation.",
  },
  {
    name: "AllergenScan FR", href: "/allergenscan", icon: Fingerprint, area: "French label review",
    description: "Review Annex II matches and DLC/DDM dates against the label, then record mandatory operator sign-off.",
  },
]

export default function Home() {
  return (
    <main id="main-content" className="site-frame pb-12">
      <section className="landing-hero" aria-labelledby="overview-title">
        <div className="min-w-0">
          <p className="type-label mb-5 flex items-center gap-2.5 text-muted-foreground">
            <span className="h-px w-5 bg-precision" aria-hidden="true" /> TypeScript systems
          </p>
          <h1 id="overview-title" className="display-heading">
            Three systems.<br />
            <span className="text-muted-foreground">Evidence first.</span>
          </h1>
          <p className="mt-6 max-w-lg text-body leading-relaxed text-muted-foreground">
            Inspect AI search mentions, reconcile shelf prices, and review French food labels in three live consoles.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Link href="/dashboard" className="action action-primary">Open GeoRadar <ArrowUpRight className="size-4" aria-hidden="true" /></Link>
            <a href="#systems" className="inline-flex min-h-10 items-center gap-2 text-small text-muted-foreground hover:text-foreground">
              Browse systems <ArrowRight className="size-4" aria-hidden="true" />
            </a>
          </div>
        </div>
        <figure className="diagram">
          <figcaption className="workspace-heading text-small font-medium">
            <span className="flex items-center gap-2"><GitBranch className="size-4 text-precision" aria-hidden="true" /> Verification stages</span>
          </figcaption>
          <ol className="diagram-track">
            {stages.map(({ icon: Icon, name, detail }) => (
              <li key={name} className="diagram-step">
                <span className="grid size-8 place-items-center rounded-sm border bg-interactive text-precision">
                  <Icon className="size-4" strokeWidth={1.65} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-small font-medium">{name}</p>
                  <p className="mt-0.5 text-label leading-relaxed text-muted-foreground">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </figure>
      </section>
      <section id="systems" aria-labelledby="systems-title" className="border-b">
        <h2 id="systems-title" className="mb-4 text-section font-semibold tracking-tight">Explore the systems</h2>
        <ul>
          {systems.map(({ name, href, icon: Icon, area, description }) => (
            <li key={href} className="system-row">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-sm border bg-surface text-precision">
                  <Icon className="size-5" strokeWidth={1.65} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-body font-semibold">{name}</h3>
                  <p className="text-label text-muted-foreground">{area}</p>
                </div>
              </div>
              <p className="text-small leading-relaxed text-muted-foreground">{description}</p>
              <Link href={href} aria-label={`Open ${name} console`} className="action justify-self-end">
                <span className="hidden sm:inline">Open console</span>
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
