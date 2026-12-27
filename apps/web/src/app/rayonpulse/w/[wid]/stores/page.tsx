import { Suspense } from "react"
import { Stores } from "@/components/rayon/store-workbench"

export default function Page({ params }: PageProps<"/rayonpulse/w/[wid]/stores">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/rayonpulse/w/[wid]/stores">, "params">) {
  const { wid } = await params
  return <Stores wid={wid} />
}
