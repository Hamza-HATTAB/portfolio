import { Suspense } from "react"
import { notFound } from "next/navigation"
import { AuditWorkbench } from "@/components/rayon/audit-workbench"

export default function Page({ params }: PageProps<"/rayonpulse/w/[wid]/audits/[aid]">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/rayonpulse/w/[wid]/audits/[aid]">, "params">) {
  const { wid, aid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(aid)) notFound()
  return <AuditWorkbench wid={wid} aid={aid} />
}
