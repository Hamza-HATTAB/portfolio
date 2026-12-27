import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { DemoLauncher } from "@/components/workbench/demo-launcher"
import { SourceBadge } from "@/components/workbench/source-badge"
import { scenarios, type Scenario } from "@/lib/demo-scenarios"

type ScenarioProps = { params: Promise<{ scenario: string }> }

export default function Page({ params }: ScenarioProps) {
  return <main id="main-content" tabIndex={-1} className="entry">
    <Suspense fallback={<p role="status">Chargement…</p>}><ScenarioEntry params={params} /></Suspense>
  </main>
}

async function ScenarioEntry({ params }: ScenarioProps) {
  const { scenario } = await params
  if (!Object.hasOwn(scenarios, scenario)) notFound()
  const id = scenario as Scenario
  return <>
    <Link href="/">Retour au portfolio</Link>
    <div><SourceBadge source="REPLAY" /><h1>{scenarios[id].title}</h1></div>
    <p>Le scénario utilise les données de démonstration et exécute le traitement sur le worker local.</p>
    <DemoLauncher key={id} scenario={id} publicEntry mode={id === "shelf-partial" ? "replay" : "both"} />
  </>
}
