import Link from "next/link"

export function SiteFooter() {
  return <footer className="site-footer">
    <Link className="site-home" href="/">Hamza Hattab</Link>
    <nav aria-label="Liens de pied de page">
      <Link href="/#project-heading">Projets</Link>
      <Link href="/espaces">Espaces de travail</Link>
      <a href="https://github.com/Hamza-HATTAB">GitHub</a>
    </nav>
  </footer>
}
