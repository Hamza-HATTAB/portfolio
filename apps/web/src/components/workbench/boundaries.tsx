"use client"

import Link from "next/link"
import { Status } from "./controls"

export function WorkspaceError({ retry, reset }: { retry?: () => void; reset?: () => void }) {
  return <section className="boundary" role="alert"><Status tone="warning">Le chargement a échoué.</Status><button onClick={retry ?? reset}>Réessayer</button></section>
}

export function Missing() {
  return <section className="boundary"><h1>Page introuvable</h1><Link href="/espaces">Choisir un espace</Link></section>
}

export function Loading() {
  return <p className="boundary" role="status"><Status>Chargement…</Status></p>
}
