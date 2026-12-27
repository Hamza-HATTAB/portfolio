import { Suspense } from "react"
import { notFound } from "next/navigation"
import { BayWorkbench } from "@/components/rayon/store-workbench"

export default function Page({ params }: PageProps<"/rayonpulse/w/[wid]/bays/[bid]">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/rayonpulse/w/[wid]/bays/[bid]">, "params">) {
  const { wid, bid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(bid)) notFound()
  return <BayWorkbench wid={wid} bid={bid} />
}
