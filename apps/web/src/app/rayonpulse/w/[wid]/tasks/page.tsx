import { Suspense } from "react"
import { TaskQueue } from "@/components/rayon/task-queue"

export default function Page({ params }: PageProps<"/rayonpulse/w/[wid]/tasks">) {
  return <Suspense fallback={<p role="status">Chargement…</p>}><Content params={params} /></Suspense>
}

async function Content({ params }: Pick<PageProps<"/rayonpulse/w/[wid]/tasks">, "params">) {
  const { wid } = await params
  return <TaskQueue wid={wid} />
}
