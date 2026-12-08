import { TaskQueue } from "@/components/rayon/task-queue"

export default async function Page({ params }: PageProps<"/rayonpulse/w/[wid]/tasks">) {
  const { wid } = await params
  return <TaskQueue wid={wid} />
}
