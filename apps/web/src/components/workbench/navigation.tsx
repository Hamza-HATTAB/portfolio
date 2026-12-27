"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Fingerprint, Radar, ScanBarcode } from "lucide-react"
import { WorkspaceOperations } from "./workspace-operations"
import type { ReactNode } from "react"

export const products = {
  georadar: { name: "GeoRadar FR", area: "geo", entry: "brands", icon: Radar },
  rayonpulse: { name: "RayonPulse AI", area: "rayon", entry: "stores", icon: ScanBarcode },
  allergenscan: { name: "AllergenScan FR", area: "allergen", entry: "establishments", icon: Fingerprint },
} as const

export type Product = keyof typeof products

export function Workspace({ product, wid, children }: { product: Product; wid: string; children: ReactNode }) {
  const pathname = usePathname()
  const base = `/${product}/w/${wid}`
  const { icon: Icon, name, entry } = products[product]
  const establishment = product === "allergenscan" ? pathname.split("/")[5] : undefined
  const links = [{ href: `${base}/${entry}`, name: { georadar: "Marques", rayonpulse: "Magasins", allergenscan: "Établissements" }[product] }]
  if (product === "rayonpulse") links.push({ href: `${base}/tasks`, name: "Tâches" })
  if (establishment) links.push(
    { href: `${base}/establishments/${establishment}/deliveries`, name: "Réceptions" },
    { href: `${base}/establishments/${establishment}/menu`, name: "Matrice du menu" },
    { href: `${base}/establishments/${establishment}/history`, name: "Historique" },
  )
  return <div className="workbench">
    <nav className="product-rail" aria-label={`Espace ${name}`}>
      <Link className="product-brand" href={`/${product}`}><Icon size={23} aria-hidden />{name}</Link>
      <div>{links.map(link => <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined}>{link.name}</Link>)}</div>
      <Link className="switch-space" href="/">Retour au portfolio</Link>
      <Link className="switch-space" href={`/espaces?produit=${product}`}>Changer d’espace</Link>
    </nav>
    <main id="main-content" tabIndex={-1} className="work-main"><WorkspaceOperations wid={wid} product={product} />{children}</main>
  </div>
}
