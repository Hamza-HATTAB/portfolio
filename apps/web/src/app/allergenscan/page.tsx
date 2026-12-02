import type { Metadata } from "next"
import { Fingerprint } from "lucide-react"

import { AllergenScanConsole } from "@/components/allergenscan-console"

export const metadata: Metadata = {
  title: "AllergenScan FR",
  description: "Review French label text, Annex II allergen matches, and DLC or DDM dates.",
}

export default function AllergenScanPage() {
  return (
    <main id="main-content" className="site-frame space-y-7 py-10 sm:py-12">
      <header className="border-b pb-6">
        <p className="type-label mb-3 flex items-center gap-2 text-muted-foreground">
          <Fingerprint className="size-4 text-precision" aria-hidden="true" /> EU 1169/2011 label review
        </p>
        <h1 className="product-title">AllergenScan FR</h1>
        <p className="mt-3 text-body text-muted-foreground">Review French ingredient and precautionary statements, check the date marking, and sign off as an operator.</p>
      </header>
      <AllergenScanConsole />
    </main>
  )
}
