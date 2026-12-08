import { notFound } from "next/navigation"
import { BrandWorkbench } from "@/components/geo/brand-workbench"

export default async function Page({ params }: PageProps<"/georadar/w/[wid]/brands/[bid]">) {
  const { wid, bid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(bid)) notFound()
  return <BrandWorkbench wid={wid} bid={bid} />
}
