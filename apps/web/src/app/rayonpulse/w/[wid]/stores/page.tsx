import { Stores } from "@/components/rayon/store-workbench"

export default async function Page({ params }: PageProps<"/rayonpulse/w/[wid]/stores">) {
  const { wid } = await params
  return <Stores wid={wid} />
}
