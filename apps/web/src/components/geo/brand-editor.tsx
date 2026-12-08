"use client"

import { useRouter } from "next/navigation"
import { apiRequest, jsonRequest } from "@/lib/api"
import { ActionError, useAction } from "../workbench/controls"
import type { Brand } from "./types"

export function BrandEditor({ path, brand, saved }: { path: string; brand?: Brand; saved: (brand: Brand) => void }) {
  const action = useAction()
  const router = useRouter()
  return <details className="work-details">
    <summary>{brand ? "Modifier la marque" : "Ajouter une marque"}</summary>
    <form className="work-form" onSubmit={action.submit(async form => {
      const result = await apiRequest<Brand>(path, jsonRequest(brand ? "PATCH" : "POST", {
        name: String(form.get("name")), homeUrl: String(form.get("url")), verticalFr: String(form.get("vertical")),
        aliases: [...new Set(String(form.get("aliases")).split("\n").map(value => value.trim()).filter(Boolean))],
      }))
      saved(result)
    })}>
      <label>Nom <input name="name" required minLength={2} maxLength={120} defaultValue={brand?.name} /></label>
      <label>Page d’accueil <input name="url" type="url" required defaultValue={brand?.homeUrl} placeholder="https://" /></label>
      <label>Secteur <input name="vertical" maxLength={120} defaultValue={brand?.verticalFr} /></label>
      <label>Alias, un par ligne <textarea name="aliases" defaultValue={brand?.aliases.join("\n")} /></label>
      <button className="primary" disabled={action.pending}>Enregistrer la marque</button>
      <ActionError error={action.error} />
    </form>
    {brand && <details><summary>Archivage</summary><button type="button" disabled={action.pending} onClick={() => void action.run(async () => {
      await apiRequest(path, jsonRequest("DELETE"))
      router.push("./")
    })}>Archiver {brand.name}</button></details>}
  </details>
}

export function CompetitorEditor({ path, brand, brands, saved }: { path: string; brand: Brand; brands: Brand[]; saved: () => void }) {
  const action = useAction()
  const alternatives = brands.filter(other => other.id !== brand.id)
  const chosen = new Set(brand.competitors?.map(item => item.competitorBrandId))
  return <details className="work-details">
    <summary>Modifier les concurrents</summary>
    {alternatives.length ? <form className="work-form" onSubmit={action.submit(async form => {
      await apiRequest(`${path}/competitors`, jsonRequest("PUT", { competitorBrandIds: form.getAll("competitor") }))
      saved()
    })}>
      <fieldset><legend>Marques à comparer</legend>
        {alternatives.map(other => <label className="check" key={other.id}>
          <input type="checkbox" name="competitor" value={other.id} defaultChecked={chosen.has(other.id)} />{other.name}
        </label>)}
      </fieldset>
      <button className="primary" disabled={action.pending}>Enregistrer la comparaison</button><ActionError error={action.error} />
    </form> : <p>Ajoutez une deuxième marque pour établir une comparaison.</p>}
  </details>
}
