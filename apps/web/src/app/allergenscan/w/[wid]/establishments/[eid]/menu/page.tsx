import { Suspense } from "react"
import { notFound } from "next/navigation"
import { MenuMatrix } from "@/components/allergen/menu-matrix"

export default function Page({ params }: PageProps<"/allergenscan/w/[wid]/establishments/[eid]/menu">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/allergenscan/w/[wid]/establishments/[eid]/menu">, "params">) {
  const { wid, eid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(eid)) notFound()
  return <MenuMatrix wid={wid} eid={eid} />
}
