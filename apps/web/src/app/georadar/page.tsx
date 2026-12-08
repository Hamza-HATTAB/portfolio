import Link from "next/link"
import { ExternalLink, Radar } from "lucide-react"

export default function Page() {
  return <main id="main-content" tabIndex={-1} className="product-public geo-public">
    <header className="public-heading">
      <p className="eyebrow"><Radar size={19} aria-hidden /> GeoRadar FR</p>
      <h1>De la mention à la source.</h1>
      <p>Suivez la présence d’une marque dans les réponses IA et inspectez les passages et citations qui justifient chaque mesure.</p>
      <Link className="button primary" href="/espaces?produit=georadar">Ouvrir GeoRadar</Link>
    </header>
    <section className="geo-public-example" aria-labelledby="geo-example">
      <header><h2 id="geo-example">Halles de Lyon — Paul Bocuse</h2><p className="sampled">Exemple documenté · publication du 14 janvier 2025</p></header>
      <div className="geo-evidence-grid">
        <div><h3>Question</h3><p>Depuis quand les Halles de Lyon occupent-elles le cours Lafayette ?</p></div>
        <div><h3>Réponse documentée</h3><blockquote>Les <mark>Halles Lyon-Paul Bocuse</mark> se sont installées sur le cours Lafayette en 1971.</blockquote></div>
        <div><h3>Citation</h3><a href="https://www.lyon.fr/sites/lyonfr/files/content/documents/2025-01/14-01%20-%20Halles%20Lyon-Paul%20Bocuse%20-%20la%20Ville%20de%20Lyon%20annonce%20les%20concessions%20s%C3%A9lectionn%C3%A9es.PDF">
          Communiqué de la Ville de Lyon, p. 1 <ExternalLink size={15} aria-hidden />
        </a></div>
      </div>
    </section>
  </main>
}
