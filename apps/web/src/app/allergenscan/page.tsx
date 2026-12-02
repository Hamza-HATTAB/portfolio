import type { Metadata } from "next"
import { Fingerprint } from "lucide-react"

import { AllergenScanConsole } from "@/components/allergenscan-console"

export const metadata: Metadata = {
  title: "AllergenScan FR",
  description: "Review French label text, Annex II allergen matches, and DLC or DDM dates.",
}

export default function AllergenScanPage() {
  return (
    <main id="main-content" className="site-frame console-page editorial-console" data-theme="cursor">
      <header className="console-heading editorial-heading">
        <p className="type-label mb-3 flex items-center gap-2 text-muted-foreground">
          <Fingerprint className="size-4 text-precision" aria-hidden="true" /> EU 1169/2011 / Annex II
        </p>
        <h1 className="product-title">AllergenScan FR</h1>
        <p className="mt-3 text-body text-muted-foreground">Review ingredients, trace warnings, and date markings before linking verified labels to your menu.</p>
      </header>
      <AllergenScanConsole />
    </main>
  )
}
