"use client"

import { Select } from "@/components/workbench/form-controls"
import { useState } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, apiResponse, jsonRequest, queryString } from "@/lib/api"
import { ActionError, ResourceState, useAction } from "../workbench/controls"
import type { Dish, List, Scan } from "./types"

export function DishEditor({ dish, base, eid, saved }: { dish?: Dish; base: string; eid: string; saved: () => void }) {
  const [dishId, setDishId] = useState(dish?.dishId)
  const [draft, setDraft] = useState<{ id: string; number: number; etag: string }>()
  const [rows, setRows] = useState([0])
  const [nextIndex, setNextIndex] = useState(1)
  const [selectedLabels, setSelectedLabels] = useState<Record<number, string>>({})
  const [cursor, setCursor] = useState<string>()
  const [loaded, setLoaded] = useState<Scan[]>([])
  const labels = useApiResource<List<Scan>>(`${base}/scans${queryString({ establishmentId: eid, cursor })}`)
  const allLabels = [...loaded, ...(labels.data?.items ?? [])]
  const revisions = Array.from(new Map(allLabels.filter(scan => scan.revisions?.[0]?.status === "SIGNED").map(scan => [scan.revisions![0].id, scan])).values())
  const action = useAction()
  const publish = useAction()
  return <>
    {!dishId ? <form className="work-form" onSubmit={action.submit(async form => {
      const created = await apiRequest<{ id: string }>(`${base}/establishments/${eid}/dishes`, jsonRequest("POST", {
        name: String(form.get("name")), category: String(form.get("category")),
      }))
      setDishId(created.id)
    })}>
      <label>Nom du plat <input name="name" placeholder="Ex. : Brioche au beurre" required maxLength={200} /></label>
      <label>Catégorie <input name="category" placeholder="Ex. : Dessert" required maxLength={120} /></label>
      <button className="primary" disabled={action.pending}>Créer le plat</button><ActionError error={action.error} />
    </form> : draft ? <div className="evidence-stack">
      <h3>Révision {draft.number} enregistrée</h3>
      <p>Publiez cette version pour l’inscrire dans la matrice du menu.</p>
      <button type="button" className="primary" disabled={!draft.etag || publish.pending} onClick={() => void publish.run(async () => {
        await apiRequest(`${base}/dish-revisions/${draft.id}/publish`, jsonRequest("POST", undefined, { "If-Match": draft.etag }))
        saved()
      })}>Publier la recette</button><ActionError error={publish.error} />
    </div> : <>
      <ResourceState resource={labels} />
      {labels.data?.nextCursor && <button type="button" onClick={() => {
        setLoaded(allLabels)
        setCursor(labels.data?.nextCursor ?? undefined)
      }}>Charger d’autres étiquettes</button>}
      <form className="work-form" onSubmit={action.submit(async form => {
        const ingredients = rows.map(index => ({ name: String(form.get(`name-${index}`)), labelRevisionId: selectedLabels[index] }))
        if (new Set(ingredients.map(item => item.labelRevisionId)).size !== ingredients.length) throw new Error("Chaque étiquette signée doit être distincte.")
        const response = await apiResponse(`${base}/dishes/${dishId}/revisions`, jsonRequest("POST", { ingredients, recipeCompleteness: form.get("completeness") }))
        const result = await response.json() as { id: string; number: number }
        setDraft({ ...result, etag: response.headers.get("etag")?.replace(/^W\//, "") ?? "" })
      })}>
        {rows.map((index, order) => <fieldset key={index}><legend>Ingrédient {order + 1}</legend>
          <label>Nom de l’ingrédient <input name={`name-${index}`} placeholder="Nom de l’ingrédient" required maxLength={200} /></label>
          <label>Étiquette signée <Select required value={selectedLabels[index] ?? ""} onChange={event => {
            const value = event.target.value
            setSelectedLabels(current => ({ ...current, [index]: value }))
          }}>
            <option value="">Choisir une révision</option>
            {revisions.map(scan => {
              const line = scan.deliveryLine
              const revision = scan.revisions![0]
              return <option key={revision.id} value={revision.id}>{line.supplierProduct.name} · {line.delivery.supplier.name} · lot {line.lotCode} · r{revision.number}</option>
            })}
          </Select></label>
          {rows.length > 1 && <button type="button" onClick={() => setRows(rows.filter(row => row !== index))}>Retirer cet ingrédient</button>}
        </fieldset>)}
        <button type="button" disabled={rows.length >= 200} onClick={() => { setRows([...rows, nextIndex]); setNextIndex(nextIndex + 1) }}>Ajouter un ingrédient</button>
        <label>Couverture de la recette <Select name="completeness" defaultValue="PARTIAL">
          <option value="PARTIAL">Recette partielle</option><option value="COMPLETE">Recette complète</option>
        </Select></label>
        <button className="primary" disabled={action.pending || !revisions.length}>Créer la révision de recette</button>
        {labels.data && !revisions.length && <p>Aucune étiquette signée disponible sur les pages chargées.</p>}
        <ActionError error={action.error} />
      </form>
    </>}
  </>
}
