import { ArrowUpRight, Fingerprint, Radar, ScanBarcode } from "lucide-react"
import Link from "next/link"

const entries = [
  { href: "/georadar", name: "GeoRadar FR", icon: Radar, copy: "Mesurer les mentions d’une marque et remonter de la tendance à la citation." },
  { href: "/rayonpulse", name: "RayonPulse AI", icon: ScanBarcode, copy: "Comparer les étiquettes en rayon aux prix du magasin et attribuer les corrections." },
  { href: "/allergenscan", name: "AllergenScan FR", icon: Fingerprint, copy: "Relier les allergènes du menu au texte français exact des étiquettes fournisseur." },
]

export default function Home() {
  return <main id="main-content" tabIndex={-1} className="portfolio">
    <section className="portfolio-intro">
      <p className="eyebrow">Portfolio · Hamza Hattab</p>
      <h1>Des systèmes d’IA dont on peut vérifier les réponses.</h1>
      <p>Trois outils pour examiner les sources, prendre une décision et garder la trace de ce qui a été vérifié.</p>
      <div className="toolbar">
        <a className="button primary" href="https://agentguardlabs.com">AgentGuard Labs <ArrowUpRight size={16} aria-hidden /></a>
        <Link className="button" href="/espaces">Ouvrir un espace de travail</Link>
      </div>
    </section>
    <section className="portfolio-projects" aria-label="Projets">
      {entries.map(({ href, name, icon: Icon, copy }) => <Link className="portfolio-project" href={href} key={href}>
        <Icon size={24} aria-hidden /><h2>{name}</h2><p>{copy}</p><ArrowUpRight size={18} aria-hidden />
      </Link>)}
    </section>
  </main>
}
