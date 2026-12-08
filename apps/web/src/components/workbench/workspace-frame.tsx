import { notFound } from "next/navigation"
import { Suspense, type ReactNode } from "react"
import { Loading } from "./boundaries"
import { Workspace, type Product } from "./navigation"

type Props = { children: ReactNode; params: Promise<{ wid: string }>; product: Product }

export function WorkspaceFrame(props: Props) {
  return <Suspense fallback={<Loading />}><ResolvedWorkspace {...props} /></Suspense>
}

async function ResolvedWorkspace({ children, params, product }: Props) {
  const { wid } = await params
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(wid)) notFound()
  return <Workspace product={product} wid={wid}>{children}</Workspace>
}
