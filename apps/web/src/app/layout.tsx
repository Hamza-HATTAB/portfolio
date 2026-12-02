import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import { SiteNav } from "@/components/site-nav"
import "./globals.css"

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] })
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] })

export const metadata: Metadata = {
  title: { default: "Fieldwork Systems", template: "%s | Fieldwork Systems" },
  description: "Explore three TypeScript systems for AI search visibility, shelf audits, and French food label review.",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-dvh">
        <a href="#main-content" className="action action-primary skip-link">
          Skip to content
        </a>
        <SiteNav />
        {children}
      </body>
    </html>
  )
}
