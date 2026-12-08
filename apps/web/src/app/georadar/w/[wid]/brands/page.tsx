import { Brands } from "@/components/geo/brand-workbench"

export default async function Page({ params }: PageProps<"/georadar/w/[wid]/brands">) {
  const { wid } = await params
  return <Brands wid={wid} />
}
