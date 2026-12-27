import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { ArchitectureStrip } from "@/components/hub/architecture-strip"
import { ProjectIndex } from "@/components/hub/project-index"

export default function Home() {
  return <main id="main-content" tabIndex={-1} className="portfolio">
    <section className="portfolio-intro">
      <p className="eyebrow">Ingénieur logiciel · Systèmes d’IA</p>
      <h1>Des systèmes d’IA dont on peut vérifier chaque décision.</h1>
      <p>Trois outils pour examiner les preuves, prendre une décision et garder la trace de ce qui a été vérifié.</p>
      <div className="toolbar">
        <Link className="button primary" href="/demo/scenarios/visibility">Explorer la démonstration <ArrowUpRight size={16} aria-hidden /></Link>
        <a className="button" href="#architecture">Voir l’architecture</a>
      </div>
    </section>
    <ArchitectureStrip />
    <ProjectIndex />
  </main>
}
