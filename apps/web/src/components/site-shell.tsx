"use client"

import { useSelectedLayoutSegments } from "next/navigation"
import { SiteNav } from "./site-nav"
import { SiteFooter as Footer } from "./site-footer"
import { products, type Product } from "@/lib/products"

export function SiteHeader() {
  const [segment, area] = useSelectedLayoutSegments()
  const product = Object.hasOwn(products, segment) ? segment as Product : undefined
  return <>
    {product && <span hidden data-site-product={product} />}
    {area !== "w" && <SiteNav segment={segment} />}
  </>
}

export function SiteFooter() {
  const [, area] = useSelectedLayoutSegments()
  return area === "w" ? null : <Footer />
}
