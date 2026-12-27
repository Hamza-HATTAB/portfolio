import { Suspense } from "react"
import { notFound } from "next/navigation"
import { ReceivingQueue } from "@/components/allergen/receiving-queue"

export default function Page({ params }: PageProps<"/allergenscan/w/[wid]/establishments/[eid]/history">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/allergenscan/w/[wid]/establishments/[eid]/history">, "params">) {
  const { wid, eid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(eid)) notFound()
  return <ReceivingQueue wid={wid} eid={eid} history />
}
