import { Suspense } from "react"
import { Brands } from "@/components/geo/brand-workbench"

export default function Page({ params }: PageProps<"/georadar/w/[wid]/brands">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/georadar/w/[wid]/brands">, "params">) {
  const { wid } = await params
  return <Brands wid={wid} />
}
