"use client"

import type { CreateMenuDishInput, EuAllergen } from "@portfolio/contracts"
import { Check, Plus } from "lucide-react"
import { useState, type FormEvent } from "react"

import { DownloadButton } from "@/components/download-button"
import { OperationFeedback } from "@/components/vision-console-controls"
import { useApiResource } from "@/hooks/use-api-resource"
import { useConsoleOperation } from "@/hooks/use-console-operation"
import { allergenLabels, allergenOptions } from "@/lib/allergen-labels"
import { apiPost } from "@/lib/api"

interface Dish extends CreateMenuDishInput {
  id: string
  aggregatedAllergens: EuAllergen[]
}

const path = "/allergenscan/dishes"

export function MenuMatrix({ scans }: { scans: { id: string; productName: string; expiryIsoDate: string | null }[] }) {
  const dishes = useApiResource<Dish[]>(path)
  const operation = useConsoleOperation()
  const [selection, setSelection] = useState<string[]>([])
  const [saved, setSaved] = useState("")
  const selected = selection.filter((id) => scans.some((scan) => scan.id === id))

  function addDish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const body: CreateMenuDishInput = {
      dishName: String(data.get("dishName")).trim(),
      categoryFr: String(data.get("categoryFr")).trim(),
      linkedScanIds: selected,
    }
    setSaved("")
    void operation.run("input", "Saving dish…", async (signal) => {
      if (body.dishName.length < 2 || body.categoryFr.length < 2) throw new Error("Enter at least two characters for the dish and category.")
      if (!body.linkedScanIds.length) throw new Error("Select at least one signed-off label.")
      const dish = await apiPost<Dish>(path, body, signal)
      if (signal.aborted) return
      form.reset()
      setSelection([])
      setSaved(`Added ${dish.dishName} to the menu matrix.`)
      dishes.refresh()
    })
  }

  return (
    <section className="editorial-module" aria-labelledby="menu-title">
      <div className="section-bar">
        <div>
          <h2 id="menu-title" className="section-heading">Restaurant menu allergen matrix</h2>
          <p className="text-small text-muted-foreground">Each dish combines recorded allergens from its signed-off supplier labels.</p>
        </div>
        <DownloadButton path="/allergenscan/menu-matrix/export" filename="allergenscan-eu-1169-2011-matrix.csv">
          Download EU 1169/2011 Matrix CSV
        </DownloadButton>
      </div>
      {dishes.error && <div className="error-row">
        <p role="alert" className="text-small text-danger">{dishes.error}</p>
        <button className="action" type="button" onClick={dishes.refresh}>Reload matrix</button>
      </div>}
      <div className="admin-split">
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Dish allergen matrix">
          <table className="data-table menu-table">
            <caption className="sr-only">Allergens recorded across linked labels by dish</caption>
            <thead><tr>
              <th className="dish-column" scope="col">Dish / category</th>
              <th scope="col">Linked labels</th>
              {allergenOptions.map((allergen) => <th key={allergen} scope="col">{allergenLabels[allergen]}</th>)}
            </tr></thead>
            <tbody>
              {dishes.data?.map((dish) => <tr key={dish.id}>
                <th className="dish-column font-medium" scope="row">{dish.dishName}<span className="block text-label text-muted-foreground">{dish.categoryFr}</span></th>
                <td className="numeric">{dish.linkedScanIds.length}</td>
                {allergenOptions.map((allergen) => <td key={allergen}>
                  {dish.aggregatedAllergens.includes(allergen) ? <><Check size={15} className="text-success" aria-hidden="true" /><span className="sr-only">Recorded</span></>
                    : <><span aria-hidden="true" className="text-muted-foreground">—</span><span className="sr-only">No match recorded</span></>}
                </td>)}
              </tr>)}
              {!dishes.data?.length && <tr><td colSpan={allergenOptions.length + 2} className="text-muted-foreground">{dishes.loading ? "Loading menu dishes…" : dishes.error ? "Menu dishes unavailable." : "No dishes added yet."}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="admin-editor">
          <h3>Add a menu dish</h3>
          <form className="editor-form" onSubmit={addDish}>
            <fieldset className="form-grid" disabled={operation.busy}>
              <label className="form-field">Dish name
                <input name="dishName" className="field" minLength={2} maxLength={100} required />
              </label>
              <label className="form-field">Category
                <input name="categoryFr" className="field" minLength={2} maxLength={60} placeholder="Entrées, desserts…" required />
              </label>
            </fieldset>
            <fieldset className="scan-link-picker" disabled={operation.busy}>
              <legend>Signed-off labels {selected.length > 0 && <span className="mono-note">({selected.length})</span>}</legend>
              {scans.length ? <div className="scan-link-options">
                {scans.map((scan) => <label key={scan.id} className="checkbox-row">
                  <input type="checkbox" checked={selected.includes(scan.id)} disabled={selected.length >= 20 && !selected.includes(scan.id)}
                    onChange={(event) => setSelection(event.target.checked ? [...selected, scan.id] : selected.filter((id) => id !== scan.id))} />
                  <span>{scan.productName}<span className="mono-note block">{scan.expiryIsoDate ? `${scan.expiryIsoDate} / ` : ""}{scan.id.slice(0, 8)}</span></span>
                </label>)}
              </div> : <p className="text-small text-muted-foreground">Sign off a supplier label to link it here.</p>}
            </fieldset>
            <button className="action action-primary" type="submit" disabled={operation.busy || !selected.length}><Plus size={15} aria-hidden="true" /> Add dish</button>
            <OperationFeedback pending={operation.feedback?.pending} error={operation.feedback?.error} />
            {saved && <p className="text-small text-success" role="status">{saved}</p>}
          </form>
        </div>
      </div>
    </section>
  )
}
