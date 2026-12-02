import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import { SiteNav } from "@/components/site-nav"
import "./globals.css"

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] })
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] })

export const metadata: Metadata = {
  title: { default: "Systems Portfolio", template: "%s | Systems Portfolio" },
  description: "Explore three TypeScript systems for AI search visibility, shelf audits, and French food label review.",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-dvh">
        <a href="#main-content" className="action action-primary sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-20">
          Skip to content
        </a>
        <SiteNav />
        {children}
      </body>
    </html>
  )
}
