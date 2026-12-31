import { notFound } from "next/navigation"
import { Suspense, type ReactNode } from "react"
import { Loading } from "./boundaries"
import { WorkspaceSessionProvider } from "./workspace-session"
import type { Product } from "@/lib/products"
import { Workspace } from "./navigation"

type Props = { children: ReactNode; params: Promise<{ wid: string }>; product: Product }

export function WorkspaceFrame(props: Props) {
  return <Suspense fallback={<Loading />}><ResolvedWorkspace {...props} /></Suspense>
}

async function ResolvedWorkspace({ children, params, product }: Props) {
  const { wid } = await params
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(wid)) notFound()
  return <WorkspaceSessionProvider wid={wid}><Workspace product={product} wid={wid}>{children}</Workspace></WorkspaceSessionProvider>
}
