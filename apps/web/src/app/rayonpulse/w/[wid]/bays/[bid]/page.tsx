import { notFound } from "next/navigation"
import { BayWorkbench } from "@/components/rayon/store-workbench"

export default async function Page({ params }: PageProps<"/rayonpulse/w/[wid]/bays/[bid]">) {
  const { wid, bid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(bid)) notFound()
  return <BayWorkbench wid={wid} bid={bid} />
}
