import { Suspense } from "react"
import { notFound } from "next/navigation"
import { SourceInspector } from "@/components/allergen/source-inspector"

export default function Page({ params }: PageProps<"/allergenscan/w/[wid]/establishments/[eid]/labels/[id]">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/allergenscan/w/[wid]/establishments/[eid]/labels/[id]">, "params">) {
  const { wid, eid, id } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(eid) || !/^[a-zA-Z0-9_-]{1,200}$/.test(id)) notFound()
  return <SourceInspector wid={wid} eid={eid} id={id} />
}
