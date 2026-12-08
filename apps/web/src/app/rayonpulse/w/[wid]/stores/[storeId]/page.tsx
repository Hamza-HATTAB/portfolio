import { notFound } from "next/navigation"
import { Stores } from "@/components/rayon/store-workbench"

export default async function Page({ params }: PageProps<"/rayonpulse/w/[wid]/stores/[storeId]">) {
  const { wid, storeId } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(storeId)) notFound()
  return <Stores wid={wid} storeId={storeId} />
}
