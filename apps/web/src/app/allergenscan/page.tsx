import Link from "next/link"
import { Fingerprint } from "lucide-react"
import { AllergenPublicExample } from "@/components/allergen/public-example"

export default function Page() {
  return <main id="main-content" tabIndex={-1} className="product-public allergen-public">
    <header className="public-heading">
      <p className="eyebrow"><Fingerprint size={19} aria-hidden /> AllergenScan FR</p>
      <h1>Chaque allergène remonte à une étiquette.</h1>
      <p>Identifiez le lot, vérifiez le texte fournisseur et retrouvez la révision utilisée pour chaque plat du menu.</p>
      <Link className="button primary" href="/espaces?produit=allergenscan">Ouvrir AllergenScan</Link>
    </header>
    <AllergenPublicExample />
  </main>
}
