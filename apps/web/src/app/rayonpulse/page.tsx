import Link from "next/link"
import { ScanBarcode } from "lucide-react"
import { RayonPublicExample } from "@/components/rayon/public-example"

export default function Page() {
  return <main id="main-content" tabIndex={-1} className="product-public rayon-public">
    <header className="public-heading">
      <p className="eyebrow"><ScanBarcode size={19} aria-hidden /> RayonPulse AI</p>
      <h1>Du rayon<br />à la correction.</h1>
      <p>Photographiez la baie, examinez la règle tarifaire du magasin et attribuez chaque correction confirmée.</p>
      <Link className="button primary" href="/espaces?produit=rayonpulse">Ouvrir RayonPulse</Link>
    </header>
    <RayonPublicExample />
  </main>
}
