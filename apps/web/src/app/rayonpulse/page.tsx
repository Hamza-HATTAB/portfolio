import type { Metadata } from "next"
import { ScanBarcode } from "lucide-react"

import { RayonPulseConsole } from "@/components/rayonpulse-console"

export const metadata: Metadata = {
  title: "RayonPulse AI",
  description: "Audit a shelf bay against the catalog and confirm cent-level differences.",
}

export default function RayonPulsePage() {
  return (
    <main id="main-content" className="site-frame space-y-7 py-10 sm:py-12">
      <header className="border-b pb-6">
        <p className="type-label mb-3 flex items-center gap-2 text-muted-foreground">
          <ScanBarcode className="size-4 text-precision" aria-hidden="true" /> Retail shelf audits
        </p>
        <h1 className="product-title">RayonPulse AI</h1>
        <p className="mt-3 text-body text-muted-foreground">Compare shelf tags against the catalog in integer cents and record an operator’s review.</p>
      </header>
      <RayonPulseConsole />
    </main>
  )
}
