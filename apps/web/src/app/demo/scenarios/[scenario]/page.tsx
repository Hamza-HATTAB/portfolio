import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { DemoLauncher } from "@/components/workbench/demo-launcher"
import { SourceBadge } from "@/components/workbench/source-badge"
import { scenarios, type Scenario } from "@/lib/demo-scenarios"

type ScenarioProps = { params: Promise<{ scenario: string }> }

const scenarioTabs = [
  { id: "visibility", label: "Visibilité GeoRadar" },
  { id: "shelf-full", label: "Audit RayonPulse" },
  { id: "brioche", label: "Allergènes AllergenScan" },
] as const

const pipelineNotes: Record<Scenario, { step1: string; step2: string; step3: string }> = {
  visibility: {
    step1: "Le scénario charge la marque, les questions et les sources utilisées pour l’analyse.",
    step2: "Le traitement rejoue les réponses enregistrées et affiche son avancement.",
    step3: "Consultez les citations, la visibilité mesurée et le correctif proposé pour la page source.",
  },
  "shelf-full": {
    step1: "La photo de la baie A04 est associée aux prix de référence du magasin lors de la capture.",
    step2: "Extraction des étiquettes et détection des écarts de prix en rayon.",
    step3: "Validez les écarts et consultez les tâches de correction.",
  },
  "shelf-partial": {
    step1: "La photo couvre une partie de la baie.",
    step2: "Les prix visibles sont comparés aux prix de référence.",
    step3: "Retrouvez chaque décision à partir de la photo et du relevé.",
  },
  brioche: {
    step1: "L’étiquette est rattachée au lot fournisseur LOT-BR-204.",
    step2: "Les mentions de l’étiquette sont examinées pour les 14 catégories d’allergènes de l’UE.",
    step3: "Retrouvez les mentions signées et les plats concernés dans la matrice du menu.",
  },
}

export default function Page({ params }: ScenarioProps) {
  return <div className="entry">
    <Suspense fallback={<p role="status">Chargement…</p>}><ScenarioEntry params={params} /></Suspense>
  </div>
}

async function ScenarioEntry({ params }: ScenarioProps) {
  const { scenario } = await params
  if (!Object.hasOwn(scenarios, scenario)) notFound()
  const id = scenario as Scenario
  const notes = pipelineNotes[id]
  return <>
    <div className="entry-switcher" aria-label="Scénarios de démonstration">
      {scenarioTabs.map(tab => (
        <Link key={tab.id} href={`/demo/scenarios/${tab.id}`} aria-current={id === tab.id ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </div>
    <div className="entry-launchpad">
      <section className="entry-main">
        <Link href="/">Retour au portfolio</Link>
        <div><SourceBadge source="REPLAY" /><h1>{scenarios[id].title}</h1></div>
        <p>Consultez l’exemple enregistré ou lancez le traitement à partir des données de démonstration.</p>
        <DemoLauncher key={id} scenario={id} publicEntry mode={id === "shelf-partial" ? "replay" : "both"} />
      </section>
      <aside className="entry-pipeline" aria-labelledby="scenario-steps">
        <h2 id="scenario-steps">Déroulement du scénario</h2>
        <ol>
          <li><strong>Données de départ</strong><span>{notes.step1}</span></li>
          <li><strong>Traitement</strong><span>{notes.step2}</span></li>
          <li><strong>Résultat</strong><span>{notes.step3}</span></li>
        </ol>
      </aside>
    </div>
  </>
}
