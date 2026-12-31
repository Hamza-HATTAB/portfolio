"use client"

import { Select } from "@/components/workbench/form-controls"
import { useRouter, useSearchParams } from "next/navigation"
import { activateDemoSession } from "@/lib/demo-session"
import { apiRequest, jsonRequest } from "@/lib/api"
import { ActionError, useAction } from "./controls"
import { products, type Product } from "@/lib/products"
import { Suspense, useState } from "react"

export function WorkspaceEntry() {
  return <Suspense fallback={<p role="status">Chargement…</p>}><WorkspaceProduct /></Suspense>
}

function WorkspaceProduct() {
  const requested = useSearchParams().get("produit")
  const product = requested && Object.hasOwn(products, requested) ? requested as Product : "georadar"
  return <EntryForm key={product} defaultProduct={product} />
}

function EntryForm({ defaultProduct }: { defaultProduct: Product }) {
  const router = useRouter()
  const [product, setProduct] = useState(defaultProduct)
  const access = useAction()
  const demo = useAction()
  const open = (wid: string) => router.push(`/${product}/w/${encodeURIComponent(wid)}/${products[product].entry}`)
  return <>
    <h1>Ouvrir un espace de travail</h1>
    <form className="work-form" onSubmit={access.submit(async form => {
      const workspaceId = String(form.get("wid")).trim()
      const token = String(form.get("token")).trim()
      if (token) await apiRequest("/v1/auth/workspace-session", jsonRequest("POST", { workspaceId, area: products[product].area, token }))
      open(workspaceId)
    })}>
      <label>Produit <Select name="produit" value={product} onChange={event => setProduct(event.target.value as Product)}>
        {Object.entries(products).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
      </Select></label>
      <label>Identifiant de l’espace <input name="wid" placeholder="Ex. : atelier-lyon" required pattern="[A-Za-z0-9_\-]{1,128}" maxLength={128} /></label>
      <label>Jeton d’accès (si nécessaire) <input name="token" placeholder="Collez votre jeton d’accès" type="password" autoComplete="off" maxLength={3800} /></label>
      <button className="primary" disabled={access.pending || demo.pending}>Ouvrir l’espace</button>
      <ActionError error={access.error} />
    </form>
    <section className="ruled-section entry-demo">
      <h2>Espace de démonstration</h2>
      <button type="button" disabled={demo.pending || access.pending} onClick={() => void demo.run(async () => {
        const session = await activateDemoSession(false)
        open(session.workspaceId)
      })}>Ouvrir la session de démonstration</button>
      <button type="button" disabled={demo.pending || access.pending} onClick={() => void demo.run(async () => {
        const session = await activateDemoSession(true)
        open(session.workspaceId)
      })}>Ouvrir la démonstration opérateur</button>
      <ActionError error={demo.error} />
    </section>
  </>
}
