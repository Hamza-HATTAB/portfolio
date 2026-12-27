import { Suspense } from "react"
import { notFound } from "next/navigation"
import { CatalogEditor } from "@/components/rayon/catalog-editor"

export default function Page({ params }: PageProps<"/rayonpulse/w/[wid]/stores/[storeId]/catalog">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/rayonpulse/w/[wid]/stores/[storeId]/catalog">, "params">) {
  const { wid, storeId } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(storeId)) notFound()
  return <CatalogEditor wid={wid} storeId={storeId} />
}
