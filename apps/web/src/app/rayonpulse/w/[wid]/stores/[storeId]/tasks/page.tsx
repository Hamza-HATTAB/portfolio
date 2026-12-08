import { notFound } from "next/navigation"
import { TaskQueue } from "@/components/rayon/task-queue"

export default async function Page({ params }: PageProps<"/rayonpulse/w/[wid]/stores/[storeId]/tasks">) {
  const { wid, storeId } = await params
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(storeId)) notFound()
  return <TaskQueue wid={wid} storeId={storeId} />
}
