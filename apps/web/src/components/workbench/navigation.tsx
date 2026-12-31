"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { products, type Product } from "@/lib/products"
import { NavDrawer } from "./nav-drawer"
import { WorkspaceOperations } from "./workspace-operations"
import type { ReactNode } from "react"

export function Workspace({ product, wid, children }: { product: Product; wid: string; children: ReactNode }) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const guestView = product === "allergenscan" && searchParams.get("vue") === "salle"
  const base = `/${product}/w/${wid}`
  const { name, entry } = products[product]
  const establishment = product === "allergenscan" ? pathname.split("/")[5] : undefined
  const links = [{ href: `${base}/${entry}`, name: { georadar: "Marques", rayonpulse: "Magasins", allergenscan: "Établissements" }[product] }]
  if (product === "rayonpulse") links.push({ href: `${base}/tasks`, name: "Tâches" })
  if (establishment) links.push(
    { href: `${base}/establishments/${establishment}/deliveries`, name: "Réceptions" },
    { href: `${base}/establishments/${establishment}/menu`, name: "Matrice du menu" },
    { href: `${base}/establishments/${establishment}/history`, name: "Historique" },
  )
  const active = links.find(link => pathname === link.href)
    ?? links.find(link => pathname.startsWith(link.href + "/"))
    ?? links[0]
  const routeLinks = (close?: () => void) => links.map(link =>
    <Link key={link.href} href={link.href} onClick={close} aria-current={pathname === link.href ? "page" : undefined}>{link.name}</Link>)
  const workspaceLinks = (close?: () => void) => <>
    <Link className="switch-space" href="/" onClick={close}>Retour au portfolio</Link>
    <Link className="switch-space" href={`/espaces?produit=${product}`} onClick={close}>Changer d’espace</Link>
  </>
  return <div className="workbench">
    <nav className="product-rail" aria-label={`Espace ${name}`}>
      <Link className="product-brand" href={`/${product}`}>{name}</Link>
      <Link className="rail-current" href={active.href} aria-current={pathname === active.href ? "page" : undefined}>{active.name}</Link>
      <div className="rail-links">{routeLinks()}{workspaceLinks()}</div>
      <NavDrawer key={pathname}>{close => <>{routeLinks(close)}{workspaceLinks(close)}</>}</NavDrawer>
    </nav>
    <div className="work-main">{!guestView && <WorkspaceOperations wid={wid} product={product} />}{children}</div>
  </div>
}
