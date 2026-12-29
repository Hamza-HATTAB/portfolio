import Link from "next/link"
import { ArchitectureStrip } from "@/components/hub/architecture-strip"
import { ProjectIndex } from "@/components/hub/project-index"

const highlights = [
  { product: "georadar", href: "/demo/scenarios/visibility", title: "GeoRadar FR", subtitle: "Maison Valmont · Citations LLM & JSON-LD", metric: "50 % visibilité" },
  { product: "rayonpulse", href: "/demo/scenarios/shelf-full", title: "RayonPulse AI", subtitle: "Baie A04 · Détection d’écart en rayon", metric: "-0,50 € écart" },
  { product: "allergenscan", href: "/demo/scenarios/brioche", title: "AllergenScan FR", subtitle: "LOT-BR-204 · Traçabilité 14 allergènes UE", metric: "14 catégories" },
] as const

export default function Home() {
  return <main id="main-content" tabIndex={-1} className="portfolio">
    <section className="portfolio-hero">
      <div className="portfolio-intro">
        <p className="eyebrow">Ingénieur logiciel · Systèmes traçables</p>
        <h1>Chaque décision laisse une preuve.</h1>
        <p>Retrouvez la source d’une réponse, vérifiez un prix en rayon ou remontez d’un plat à son étiquette.</p>
        <div className="toolbar">
          <Link className="button primary" href="/demo/scenarios/visibility">Explorer la démonstration</Link>
          <a className="button quiet-action" href="#architecture">Voir l’architecture</a>
        </div>
      </div>
      <aside className="hero-showcase" aria-label="Systèmes en production">
        <div className="hero-showcase-head">
          <span>3 domaines vérifiables</span>
          <span>PostgreSQL · BullMQ · SSE</span>
        </div>
        <div className="hero-showcase-list">
          {highlights.map(item => <Link key={item.product} className="hero-showcase-item" data-product={item.product} href={item.href}>
            <div>
              <strong>{item.title}</strong>
              <small>{item.subtitle}</small>
            </div>
            <span className="hero-showcase-metric">{item.metric}</span>
          </Link>)}
        </div>
      </aside>
    </section>
    <ProjectIndex />
    <ArchitectureStrip />
  </main>
}
