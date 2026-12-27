"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { products } from "./workbench/navigation"

export function SiteNav() {
  const pathname = usePathname()
  if (/^\/(georadar|rayonpulse|allergenscan)\/w\//.test(pathname)) return null
  return <header className="site-header">
    <Link className="site-home" href="/">Hamza Hattab</Link>
    <nav aria-label="Navigation principale">
      {pathname === "/" ? <>
        <a href="#project-heading">Projets</a>
        <a href="#architecture">Architecture</a>
        <a href="https://github.com/Hamza-HATTAB">GitHub</a>
      </> : Object.entries(products).map(([slug, { name }]) =>
        <Link key={slug} href={`/${slug}`} aria-current={pathname === `/${slug}` ? "page" : undefined}>{name}</Link>)}
      <Link href="/espaces" aria-current={pathname === "/espaces" ? "page" : undefined}>Espaces</Link>
    </nav>
  </header>
}
