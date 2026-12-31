import type { Metadata } from "next"
import { Suspense } from "react"
import { SiteHeader, SiteFooter } from "@/components/site-shell"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: "Hamza Hattab", template: "%s · Hamza Hattab" },
  description: "Portfolio de Hamza Hattab. Visibilité IA, audits en rayon et traçabilité des étiquettes alimentaires.",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr">
      <body>
        <a href="#main-content" className="skip-link">Aller au contenu</a>
        <Suspense><SiteHeader /></Suspense>
        <main id="main-content" tabIndex={-1}>{children}</main>
        <Suspense><SiteFooter /></Suspense>
      </body>
    </html>
  )
}
