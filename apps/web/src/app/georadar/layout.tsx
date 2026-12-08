import type { Metadata } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = { title: "GeoRadar FR" }

export default function ProductLayout({ children }: { children: ReactNode }) {
  return <div className="product georadar">{children}</div>
}
