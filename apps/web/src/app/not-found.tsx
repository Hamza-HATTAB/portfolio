import type { Metadata } from "next"
import Link from "next/link"

export const metadata: Metadata = { title: "Page introuvable" }

export default function NotFound() {
  return <section className="boundary">
    <h1>Page introuvable</h1>
    <p>Cette adresse ne correspond à aucune page du portfolio.</p>
    <Link href="/">Retour au portfolio</Link>
  </section>
}
