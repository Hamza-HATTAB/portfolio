import { Suspense } from "react"
import { notFound } from "next/navigation"
import { BrandWorkbench } from "@/components/geo/brand-workbench"

export default function Page({ params }: PageProps<"/georadar/w/[wid]/brands/[bid]">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/georadar/w/[wid]/brands/[bid]">, "params">) {
  const { wid, bid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(bid)) notFound()
  return <BrandWorkbench wid={wid} bid={bid} />
}
