import { Suspense } from "react"
import { notFound } from "next/navigation"
import { PromptEditor } from "@/components/geo/prompt-editor"

export default function Page({ params }: PageProps<"/georadar/w/[wid]/brands/[bid]/prompts">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/georadar/w/[wid]/brands/[bid]/prompts">, "params">) {
  const { wid, bid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(bid)) notFound()
  return <PromptEditor wid={wid} bid={bid} />
}
