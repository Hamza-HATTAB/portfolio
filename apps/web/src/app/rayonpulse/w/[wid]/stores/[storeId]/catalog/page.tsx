import { notFound } from "next/navigation"
import { CatalogEditor } from "@/components/rayon/catalog-editor"

export default async function Page({ params }: PageProps<"/rayonpulse/w/[wid]/stores/[storeId]/catalog">) {
  const { wid, storeId } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(storeId)) notFound()
  return <CatalogEditor wid={wid} storeId={storeId} />
}
