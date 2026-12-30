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
    step1: "Clé d’idempotence vérifiée, réservation budget micro-EUR et écriture Outbox.",
    step2: "Le worker exécute le replay déterministe et diffuse l’avancement via SSE.",
    step3: "Citations vérifiées, tendances SVG multi-séries et patch JSON-LD exportable.",
  },
  "shelf-full": {
    step1: "Admission du cliché Baie A04 et comparaison immuable avec le tarif magasin.",
    step2: "Extraction des étiquettes et détection des écarts de prix en rayon.",
    step3: "Revue humaine verrouillée par ETag et création de la tâche corrective.",
  },
  "shelf-partial": {
    step1: "Admission partielle de la baie avec couverture contrôlée.",
    step2: "Validation de la divergence sur l’échantillon capturé.",
    step3: "Traçabilité complète de la décision vers le journal d’audit.",
  },
  brioche: {
    step1: "Enregistrement du lot fournisseur LOT-BR-204 et verrouillage de la révision.",
    step2: "Analyse des mentions françaises et normalisation sur les 14 allergènes UE.",
    step3: "Signature SHA-256 et propagation sur la matrice des plats concernés.",
  },
}

export default function Page({ params }: ScenarioProps) {
  return <main id="main-content" tabIndex={-1} className="entry">
    <Suspense fallback={<p role="status">Chargement…</p>}><ScenarioEntry params={params} /></Suspense>
  </main>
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
        <p>Le scénario utilise les données de démonstration et exécute le traitement sur le service de traitement en arrière-plan.</p>
        <DemoLauncher key={id} scenario={id} publicEntry mode={id === "shelf-partial" ? "replay" : "both"} />
      </section>
      <aside className="entry-pipeline" aria-label="Pipeline d’exécution">
        <h2>Pipeline &amp; preuves attendues</h2>
        <ol>
          <li><strong>1. Admission idempotente &amp; Outbox</strong><span>{notes.step1}</span></li>
          <li><strong>2. Worker BullMQ &amp; flux SSE</strong><span>{notes.step2}</span></li>
          <li><strong>3. Preuve immuable &amp; export</strong><span>{notes.step3}</span></li>
        </ol>
      </aside>
    </div>
  </>
}
