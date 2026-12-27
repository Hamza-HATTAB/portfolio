import Link from "next/link"
import type { ReactNode } from "react"

export function EmptyState({ children, action, href }: { children: ReactNode; action?: ReactNode; href?: string }) {
  return <div className="empty-state">
    <p>{children}</p>
    {action ?? (href && <Link className="button" href={href}>Choisir un espace de travail</Link>)}
  </div>
}
