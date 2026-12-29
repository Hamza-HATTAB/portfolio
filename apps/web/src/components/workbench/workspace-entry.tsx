"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { apiRequest, jsonRequest } from "@/lib/api"
import { ActionError, useAction } from "./controls"
import { products, type Product } from "./navigation"
import { Suspense, useState } from "react"

export function WorkspaceEntry() {
  return <Suspense fallback={<p role="status">Chargement…</p>}><EntryForm /></Suspense>
}

function EntryForm() {
  const params = useSearchParams()
  const router = useRouter()
  const defaultProduct = params.get("produit")
  const [product, setProduct] = useState<Product>(defaultProduct && Object.hasOwn(products, defaultProduct) ? defaultProduct as Product : "georadar")
  const access = useAction()
  const demo = useAction()
  const open = (wid: string) => router.push(`/${product}/w/${encodeURIComponent(wid)}/${products[product].entry}`)
  return <>
    <h1>Ouvrir un espace de travail</h1>
    <label>Produit <select value={product} onChange={event => setProduct(event.target.value as Product)}>
      {Object.entries(products).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
    </select></label>
    <form className="work-form" onSubmit={access.submit(async form => {
      const workspaceId = String(form.get("wid")).trim()
      const token = String(form.get("token")).trim()
      if (token) await apiRequest("/v1/auth/workspace-session", jsonRequest("POST", { workspaceId, area: products[product].area, token }))
      open(workspaceId)
    })}>
      <label>Identifiant de l’espace <input name="wid" required pattern="[A-Za-z0-9_\-]{1,128}" maxLength={128} /></label>
      <label>Jeton d’accès (si nécessaire) <input name="token" type="password" autoComplete="off" maxLength={3800} /></label>
      <button className="primary" disabled={access.pending || demo.pending}>Ouvrir l’espace</button>
      <ActionError error={access.error} />
    </form>
    <section className="ruled-section entry-demo">
      <h2>Espace de démonstration</h2>
      <button type="button" disabled={demo.pending || access.pending} onClick={() => void demo.run(async () => {
        const session = await apiRequest<{ workspaceId: string }>("/v1/auth/dev-session", jsonRequest("POST"))
        open(session.workspaceId)
      })}>Ouvrir la session de démonstration</button>
      <button type="button" disabled={demo.pending || access.pending} onClick={() => void demo.run(async () => {
        const session = await apiRequest<{ workspaceId: string }>("/v1/auth/dev-session/operator", jsonRequest("POST"))
        open(session.workspaceId)
      })}>Ouvrir la démonstration opérateur</button>
      <ActionError error={demo.error} />
    </section>
  </>
}
