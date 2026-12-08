import { notFound } from "next/navigation"
import { ReceivingQueue } from "@/components/allergen/receiving-queue"

export default async function Page({ params }: PageProps<"/allergenscan/w/[wid]/establishments/[eid]/deliveries">) {
  const { wid, eid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(eid)) notFound()
  return <ReceivingQueue wid={wid} eid={eid} />
}
