import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { ProjectPhoto } from "./project-photo"
import { DemoLauncher } from "../workbench/demo-launcher"
import { SourceBadge } from "../workbench/source-badge"

const entries = [
  { id: "georadar", scenario: "visibility", name: "GeoRadar FR", from: "Mention", to: "Citation", detail: "Comparez la visibilité d’une marque et vérifiez la citation derrière chaque réponse." },
  { id: "rayonpulse", scenario: "shelf-full", name: "RayonPulse AI", from: "Photo", to: "Correction", detail: "Contrôlez le prix d’une étiquette et attribuez la correction au magasin.", photo: "/fixtures/bay-a04.png" },
  { id: "allergenscan", scenario: "brioche", name: "AllergenScan FR", from: "Étiquette", to: "Recette", detail: "Suivez le texte d’un lot fournisseur jusqu’aux plats concernés.", photo: "/fixtures/brioche-label.png" },
] as const

export function ProjectIndex() {
  return <section className="project-index" aria-labelledby="project-heading">
    <h2 id="project-heading">Projets</h2>
    {entries.map(entry => <article className="project-row" key={entry.id} data-product={entry.id}>
      <div className="project-copy">
        <h3>{entry.name}</h3><p>{entry.detail}</p>
        <div className="toolbar">
          <DemoLauncher scenario={entry.scenario} publicEntry mode="open" />
          <Link href={`/demo/scenarios/${entry.scenario}`}>Scénario <ArrowUpRight size={14} aria-hidden /></Link>
          <Link href={`/${entry.id}`}>Exemple public</Link>
        </div>
      </div>
      <figure className="project-evidence">
        <div className="project-evidence-body">
          {"photo" in entry ? <ProjectPhoto src={entry.photo} title={entry.id === "rayonpulse" ? "Photo de la baie A04" : "Étiquette du lot de brioche"} />
            : <div className="preview-citation">
              <span>geo / maison-valmont</span>
              <blockquote><mark>Maison Valmont</mark> propose des buffets artisanaux pour les réunions et événements d’entreprise à Lyon.</blockquote>
            </div>}
        </div>
        <figcaption><span>{entry.from} <span aria-hidden>⟶</span> {entry.to}</span><SourceBadge source="REPLAY" /></figcaption>
      </figure>
    </article>)}
  </section>
}
