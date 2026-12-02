import type { Metadata } from "next"
import { ScanBarcode } from "lucide-react"

import { RayonPulseConsole } from "@/components/rayonpulse-console"

export const metadata: Metadata = {
  title: "RayonPulse AI",
  description: "Audit a shelf bay against the catalog and confirm cent-level differences.",
}

export default function RayonPulsePage() {
  return (
    <main id="main-content" className="site-frame console-page editorial-console" data-theme="cursor">
      <header className="console-heading editorial-heading">
        <p className="type-label mb-3 flex items-center gap-2 text-muted-foreground">
          <ScanBarcode className="size-4 text-precision" aria-hidden="true" /> Retail operations
        </p>
        <h1 className="product-title">RayonPulse AI</h1>
        <p className="mt-3 text-body text-muted-foreground">Compare shelf tags with the catalog and verify price discrepancies at cent precision.</p>
      </header>
      <RayonPulseConsole />
    </main>
  )
}
