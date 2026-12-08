import type { Metadata } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = { title: "AllergenScan FR" }

export default function ProductLayout({ children }: { children: ReactNode }) {
  return <div className="product allergenscan">{children}</div>
}
