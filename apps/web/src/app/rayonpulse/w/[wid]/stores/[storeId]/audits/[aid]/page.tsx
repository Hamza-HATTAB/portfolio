import { notFound } from "next/navigation"
import { AuditWorkbench } from "@/components/rayon/audit-workbench"

export default async function Page({ params }: PageProps<"/rayonpulse/w/[wid]/stores/[storeId]/audits/[aid]">) {
  const { wid, aid, storeId } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(aid) || !/^[a-zA-Z0-9_-]{1,200}$/.test(storeId)) notFound()
  return <AuditWorkbench wid={wid} aid={aid} storeId={storeId} />
}
