import { notFound } from "next/navigation"
import { PromptEditor } from "@/components/geo/prompt-editor"

export default async function Page({ params }: PageProps<"/georadar/w/[wid]/brands/[bid]/prompts">) {
  const { wid, bid } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(bid)) notFound()
  return <PromptEditor wid={wid} bid={bid} />
}
