import { Suspense } from "react"
import { notFound } from "next/navigation"
import { ScanWorkbench } from "@/components/geo/scan-workbench"

export default function Page({ params }: PageProps<"/georadar/w/[wid]/scans/[sid]">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/georadar/w/[wid]/scans/[sid]">, "params">) {
  const { wid, sid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(sid)) notFound()
  return <ScanWorkbench wid={wid} sid={sid} />
}
