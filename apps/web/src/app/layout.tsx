import type { Metadata } from "next"
import { Suspense } from "react"
import { SiteNav } from "@/components/site-nav"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: "Hamza Hattab", template: "%s · Hamza Hattab" },
  description: "Portfolio de Hamza Hattab. Visibilité IA, audits en rayon et traçabilité des étiquettes alimentaires.",
}

const productFonts = "https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Semi+Condensed:wght@400;500;600&family=Geist:wght@400..600&family=IBM+Plex+Mono&family=Source+Sans+3:wght@400..600&family=Spectral:wght@400;600&display=swap"

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr">
      <head>
        <link rel="stylesheet" href={productFonts} referrerPolicy="no-referrer" />
      </head>
      <body>
        <a href="#main-content" className="skip-link">Aller au contenu</a>
        <Suspense><SiteNav /></Suspense>
        {children}
      </body>
    </html>
  )
}
