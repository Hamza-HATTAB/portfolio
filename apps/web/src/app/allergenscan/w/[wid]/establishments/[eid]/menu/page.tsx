import { notFound } from "next/navigation"
import { MenuMatrix } from "@/components/allergen/menu-matrix"

export default async function Page({ params }: PageProps<"/allergenscan/w/[wid]/establishments/[eid]/menu">) {
  const { wid, eid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(eid)) notFound()
  return <MenuMatrix wid={wid} eid={eid} />
}
