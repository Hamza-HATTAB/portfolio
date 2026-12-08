import { Establishments } from "@/components/allergen/receiving-queue"

export default async function Page({ params }: PageProps<"/allergenscan/w/[wid]/establishments">) {
  const { wid } = await params
  return <Establishments wid={wid} />
}
