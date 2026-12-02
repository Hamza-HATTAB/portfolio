import type { Metadata } from "next"

import { GeoRadarDashboard } from "@/components/georadar-dashboard"

export const metadata: Metadata = {
  title: "GeoRadar FR",
  description: "Review AI visibility and structured data for Maison Valmont.",
}

export default function DashboardPage() {
  return <GeoRadarDashboard />
}
