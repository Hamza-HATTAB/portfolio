import { Suspense } from "react"
import { Establishments } from "@/components/allergen/receiving-queue"

export default function Page({ params }: PageProps<"/allergenscan/w/[wid]/establishments">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/allergenscan/w/[wid]/establishments">, "params">) {
  const { wid } = await params
  return <Establishments wid={wid} />
}
