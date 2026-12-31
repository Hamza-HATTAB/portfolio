"use client"

import { Summary } from "@/components/workbench/form-controls"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { apiRequest, jsonRequest } from "@/lib/api"
import { ActionError, useAction } from "../workbench/controls"
import { ActionDrawer, CreateDrawer } from "../workbench/create-drawer"
import type { Brand } from "./types"

function brandInput(form: FormData) {
  return {
    name: String(form.get("name")).trim(),
    homeUrl: String(form.get("url")).trim(),
    verticalFr: String(form.get("vertical")).trim(),
    aliases: [...new Set(String(form.get("aliases")).split("\n").map(value => value.trim()).filter(Boolean))],
  }
}

function BrandFields({ brand }: { brand?: Brand }) {
  return <>
    <label>Nom <input name="name" placeholder="Ex. : Maison Valmont" required minLength={2} maxLength={120} defaultValue={brand?.name} /></label>
    <label>Page d’accueil <input name="url" type="url" required defaultValue={brand?.homeUrl} placeholder="https://" /></label>
    <label>Secteur <input name="vertical" placeholder="Ex. : Mobilier et décoration" maxLength={120} defaultValue={brand?.verticalFr} /></label>
    <label>Alias, un par ligne <textarea name="aliases" placeholder="Ex. : Valmont Maison" defaultValue={brand?.aliases.join("\n")} /></label>
  </>
}

export function BrandEditor({ path, brand, saved }: { path: string; brand?: Brand; saved: (brand: Brand) => void }) {
  const archive = useAction()
  const router = useRouter()
  return <div className="toolbar">
    <CreateDrawer title={brand ? "Modifier la marque" : "Ajouter une marque"} submitLabel="Enregistrer la marque"
      save={async form => saved(await apiRequest<Brand>(path, jsonRequest(brand ? "PATCH" : "POST", brandInput(form))))}>
      <BrandFields brand={brand} />
    </CreateDrawer>
    {brand && <details className="brand-archive"><Summary>Archivage</Summary><button type="button" disabled={archive.pending} onClick={() => void archive.run(async () => {
      await apiRequest(path, jsonRequest("DELETE"))
      router.push("./")
    })}>Archiver {brand.name}</button><ActionError error={archive.error} /></details>}
  </div>
}

export function CompetitorEditor({ path, collection, brand, brands, saved, registered }: {
  path: string; collection: string; brand: Brand; brands: Brand[]; saved: () => void; registered: () => void
}) {
  const compare = useAction()
  const create = useAction()
  const [created, setCreated] = useState<Brand[]>([])
  const alternatives = [...brands, ...created.filter(newBrand => !brands.some(other => other.id === newBrand.id))]
    .filter(other => other.id !== brand.id && !other.archivedAt)
  const chosen = new Set([...brand.competitors?.map(item => item.competitorBrandId) ?? [], ...created.map(other => other.id)])
  return <ActionDrawer busy={compare.pending || create.pending} title="Modifier les concurrents">{close => <>
    {alternatives.length > 0 && <form className="work-form" onSubmit={compare.submit(async form => {
      await apiRequest(`${path}/competitors`, jsonRequest("PUT", { competitorBrandIds: form.getAll("competitor") }))
      setCreated([])
      saved()
      close()
    })}>
      <fieldset><legend>Marques à comparer</legend>
        {alternatives.map(other => <label className="check" key={other.id}>
          <input type="checkbox" name="competitor" value={other.id} defaultChecked={chosen.has(other.id)} />{other.name}
        </label>)}
      </fieldset>
      <button className="primary" disabled={compare.pending || create.pending}>Enregistrer la comparaison</button>
      <ActionError error={compare.error} />
    </form>}
    <details className="work-details" open={alternatives.length === 0 || undefined}>
      <Summary>Ajouter une marque concurrente</Summary>
      <form className="work-form" onSubmit={event => {
        const form = event.currentTarget
        create.submit(async fields => {
          const result = await apiRequest<Brand>(collection, jsonRequest("POST", brandInput(fields)))
          setCreated(current => [...current, result])
          registered()
          form.reset()
        })(event)
      }}>
        <BrandFields />
        <button type="submit" disabled={create.pending || compare.pending}>Créer la marque</button>
        <ActionError error={create.error} />
      </form>
    </details>
  </>}</ActionDrawer>
}
