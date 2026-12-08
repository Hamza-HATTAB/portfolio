import type { Metadata } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = { title: "RayonPulse AI" }

export default function ProductLayout({ children }: { children: ReactNode }) {
  return <div className="product rayonpulse">{children}</div>
}
