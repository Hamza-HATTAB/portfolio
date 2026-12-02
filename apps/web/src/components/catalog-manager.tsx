"use client"

import type { UpsertCatalogSkuInput } from "@portfolio/contracts"
import { Pencil, Save } from "lucide-react"
import { useState, type FormEvent } from "react"

import { OperationFeedback } from "@/components/vision-console-controls"
import { useApiResource } from "@/hooks/use-api-resource"
import { useConsoleOperation } from "@/hooks/use-console-operation"
import { apiPost } from "@/lib/api"

interface CatalogSku extends UpsertCatalogSkuInput {
  id: string
}

const path = "/rayonpulse/catalog"

export function CatalogManager() {
  const catalog = useApiResource<CatalogSku[]>(path)
  const operation = useConsoleOperation()
  const [editing, setEditing] = useState<CatalogSku>()
  const [formVersion, setFormVersion] = useState(0)
  const [saved, setSaved] = useState("")

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const promo = String(data.get("promoPriceCents")).trim()
    const body: UpsertCatalogSkuInput = {
      ean13: String(data.get("ean13")).trim(),
      productName: String(data.get("productName")).trim(),
      expectedPriceCents: Number(data.get("expectedPriceCents")),
      promoPriceCents: promo === "" ? null : Number(promo),
      minFacings: Number(data.get("minFacings")),
    }
    setSaved("")
    void operation.run("input", "Saving catalog SKU…", async (signal) => {
      if (body.productName.length < 2) throw new Error("Enter a product name with at least two characters.")
      const sku = await apiPost<CatalogSku>(path, body, signal)
      if (signal.aborted) return
      setEditing(sku)
      setFormVersion((version) => version + 1)
      setSaved(`Saved ${sku.productName}.`)
      catalog.refresh()
    })
  }

  function edit(sku?: CatalogSku) {
    setSaved("")
    setEditing(sku)
    setFormVersion((version) => version + 1)
    document.getElementById("sku-editor")?.scrollIntoView({ block: "nearest" })
  }

  return (
    <section className="editorial-module" aria-labelledby="catalog-title">
      <div className="section-bar">
        <div>
          <h2 className="section-heading" id="catalog-title">Catalog SKU manager</h2>
          <p className="text-small text-muted-foreground">Catalog changes apply to new audits.</p>
        </div>
        {catalog.data && <span className="mono-note">{catalog.data.length} SKUs</span>}
      </div>
      {catalog.error && <div className="error-row">
        <p role="alert" className="text-small text-danger">{catalog.error}</p>
        <button className="action" type="button" onClick={catalog.refresh}>Reload catalog</button>
      </div>}
      <div className="admin-split">
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Catalog SKUs">
          <table className="data-table catalog-table">
            <thead><tr><th scope="col">Product / EAN-13</th><th scope="col">Expected (¢)</th><th scope="col">Promo (¢)</th><th scope="col"><span className="sr-only">Edit SKU</span></th></tr></thead>
            <tbody>
              {catalog.data?.map((sku) => <tr key={sku.id}>
                <th scope="row" className="font-medium">{sku.productName}<span className="mono-note block">{sku.ean13}</span></th>
                <td className="numeric">{sku.expectedPriceCents}</td>
                <td className="numeric">{sku.promoPriceCents ?? "—"}</td>
                <td><button className="icon-action" type="button" aria-label={`Edit ${sku.productName}`} disabled={operation.busy} onClick={() => edit(sku)}><Pencil size={15} aria-hidden="true" /></button></td>
              </tr>)}
              {!catalog.data?.length && <tr><td colSpan={4} className="text-muted-foreground">{catalog.loading ? "Loading catalog…" : catalog.error ? "Catalog unavailable." : "No products in the catalog."}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="admin-editor" id="sku-editor">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3>{editing ? "Edit SKU" : "Add or update SKU"}</h3>
            {editing && <button className="quiet-link text-small" type="button" onClick={() => edit()} disabled={operation.busy}>Add another SKU</button>}
          </div>
          <form key={formVersion} className="editor-form" onSubmit={save}>
            <fieldset className="form-grid" disabled={operation.busy}>
              <label className="form-field full-field">Product name
                <input className="field" name="productName" minLength={2} maxLength={120} defaultValue={editing?.productName} required />
              </label>
              <label className="form-field">EAN-13
                <input className="field numeric" name="ean13" inputMode="numeric" pattern="[0-9]{13}" title="Enter all 13 digits" maxLength={13} defaultValue={editing?.ean13} readOnly={!!editing} required />
              </label>
              <label className="form-field">Minimum facings
                <input className="field numeric" name="minFacings" type="number" min={1} max={50} step={1} defaultValue={editing?.minFacings ?? 2} required />
              </label>
              <label className="form-field">Expected price (¢)
                <input className="field numeric" name="expectedPriceCents" type="number" min={1} max={2147483647} step={1} defaultValue={editing?.expectedPriceCents} required />
              </label>
              <label className="form-field">Promo price (¢)
                <input className="field numeric" name="promoPriceCents" type="number" min={1} max={2147483647} step={1} defaultValue={editing?.promoPriceCents ?? ""} />
              </label>
            </fieldset>
            <button className="action action-primary" type="submit" disabled={operation.busy}><Save size={15} aria-hidden="true" /> Save SKU</button>
            <OperationFeedback pending={operation.feedback?.pending} error={operation.feedback?.error} />
            {saved && <p className="text-small text-success" role="status">{saved}</p>}
          </form>
        </div>
      </div>
    </section>
  )
}
