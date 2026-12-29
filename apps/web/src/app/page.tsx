import Link from "next/link"
import { ArchitectureStrip } from "@/components/hub/architecture-strip"
import { ProjectIndex } from "@/components/hub/project-index"

export default function Home() {
  return <main id="main-content" tabIndex={-1} className="portfolio">
    <section className="portfolio-intro">
      <p className="eyebrow">Ingénieur logiciel</p>
      <h1>Chaque décision laisse une preuve.</h1>
      <p>Retrouvez la source d’une réponse, vérifiez un prix en rayon ou remontez d’un plat à son étiquette.</p>
      <div className="toolbar">
        <Link className="button primary" href="/demo/scenarios/visibility">Explorer la démonstration</Link>
        <a className="button quiet-action" href="#architecture">Voir l’architecture</a>
      </div>
    </section>
    <ArchitectureStrip />
    <ProjectIndex />
  </main>
}
