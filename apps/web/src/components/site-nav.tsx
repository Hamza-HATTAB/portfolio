"use client"

import Link from "next/link"
import { products } from "@/lib/products"
import { NavDrawer } from "./workbench/nav-drawer"

export function SiteNav({ segment }: { segment?: string }) {
  const links = (close?: () => void) => <>
    {!segment ? <>
      <a href="#project-heading" onClick={close}>Projets</a>
      <a href="#architecture" onClick={close}>Architecture</a>
      <a href="https://github.com/Hamza-HATTAB" onClick={close}>GitHub</a>
    </> : Object.entries(products).map(([slug, { name }]) =>
      <Link key={slug} href={`/${slug}`} onClick={close} aria-current={segment === slug ? "page" : undefined}>{name}</Link>)}
    <Link href="/espaces" onClick={close} aria-current={segment === "espaces" ? "page" : undefined}>Espaces</Link>
  </>
  return <header className="site-header">
    <Link className="site-home" href="/">Hamza Hattab</Link>
    <nav className="site-links" aria-label="Navigation principale">{links()}</nav>
    <NavDrawer key={segment}>{links}</NavDrawer>
  </header>
}
