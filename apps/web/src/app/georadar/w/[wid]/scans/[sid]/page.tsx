import { notFound } from "next/navigation"
import { ScanWorkbench } from "@/components/geo/scan-workbench"

export default async function Page({ params }: PageProps<"/georadar/w/[wid]/scans/[sid]">) {
  const { wid, sid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(sid)) notFound()
  return <ScanWorkbench wid={wid} sid={sid} />
}
