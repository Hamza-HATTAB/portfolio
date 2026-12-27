import { Suspense } from "react"
import { notFound } from "next/navigation"
import { AuditWorkbench } from "@/components/rayon/audit-workbench"

export default function Page({ params }: PageProps<"/rayonpulse/w/[wid]/stores/[storeId]/audits/[aid]">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/rayonpulse/w/[wid]/stores/[storeId]/audits/[aid]">, "params">) {
  const { wid, aid, storeId } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(aid) || !/^[a-zA-Z0-9_-]{1,200}$/.test(storeId)) notFound()
  return <AuditWorkbench wid={wid} aid={aid} storeId={storeId} />
}
