"use client"

import { Select, Summary } from "@/components/workbench/form-controls"
import { isValidEan13, PackUnitSchema } from "@portfolio/contracts"
import { useState } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, formatCents, formatDate, jsonRequest, workspaceApi } from "@/lib/api"
import { ActionError, ResourceState, Title, useAction } from "../workbench/controls"
import { useWorkspaceSession } from "../workbench/workspace-session"
import type { Audit, Bay, Promotion, Sku, Store } from "./types"

export function CatalogEditor({ wid, storeId }: { wid: string; storeId: string }) {
  const manage = useWorkspaceSession()?.capabilities.manage
  const base = `${workspaceApi(wid)}/rayon`
  const storePath = `${base}/stores/${storeId}`
  const catalog = useApiResource<Sku[]>(`${base}/skus`)
  const stores = useApiResource<Store[]>(`${base}/stores`)
  const promotions = useApiResource<Promotion[]>(`${storePath}/promotions`)
  const bays = useApiResource<Bay[]>(`${storePath}/bays`)
  const audits = useApiResource<Audit[]>(`${base}/audits`)
  const [query, setQuery] = useState("")
  const [skuId, setSkuId] = useState("")
  const [auditId, setAuditId] = useState("")
  const [savedPrice, setSavedPrice] = useState("")
  const captured = useApiResource<Audit>(auditId ? `${base}/audits/${auditId}` : undefined)
  const store = stores.data?.find(item => item.id === storeId)
  const action = useAction()
  const priceAction = useAction()
  const promoAction = useAction()
  const filtered = catalog.data?.filter(item => `${item.productName} ${item.ean13}`.toLocaleLowerCase("fr").includes(query.trim().toLocaleLowerCase("fr")))
  const bayIds = new Set(bays.data?.map(bay => bay.id))
  const storeAudits = audits.data?.filter(audit => audit.bayId && bayIds.has(audit.bayId))
  const seen = captured.data?.comparisonSnapshot?.catalog.find(item => item.id === skuId)
  const skuSelect = <label>Référence <Select required value={skuId} onChange={event => setSkuId(event.target.value)}>
    <option value="">Choisir une référence</option>
    {catalog.data?.map(item => <option key={item.id} value={item.id}>{item.productName} · {item.ean13}</option>)}
  </Select></label>
  const zone = <p>Dates au fuseau {store?.timeZone ?? "Europe/Paris"} · saisissez le décalage horaire (ex. 2026-12-07T09:00:00+01:00).</p>
  return <>
    <Title eyebrow={store?.name}>Catalogue et prix</Title>
    <ResourceState resource={catalog} />
    <label>Rechercher par produit ou EAN <input type="search" placeholder="Ex. : Café ou 3760123456789" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <div className="table-scroll"><table><thead><tr><th scope="col">Produit</th><th scope="col">EAN-13</th><th scope="col">Conditionnement</th></tr></thead>
      <tbody>{filtered?.map(item => <tr key={item.id}><th scope="row"><button type="button" aria-pressed={skuId === item.id} onClick={() => setSkuId(item.id)}>{item.productName}</button></th>
        <td>{item.ean13}</td><td>{item.packCount ?? 1} × {item.packQuantity ?? "—"} {item.packUnit}</td></tr>)}</tbody></table></div>
    {filtered?.length === 0 && <p>Aucune référence trouvée.</p>}
    {manage && <details className="work-details"><Summary>Ajouter une référence</Summary>
      <form className="work-form" onSubmit={action.submit(async form => {
        const ean13 = String(form.get("ean"))
        if (!isValidEan13(ean13)) throw new Error("Le chiffre de contrôle EAN-13 est invalide.")
        const sku = await apiRequest<Sku>(`${base}/skus`, jsonRequest("POST", {
          ean13, productName: String(form.get("name")), packQuantity: String(form.get("quantity")).replace(",", "."),
          packUnit: String(form.get("unit")), packCount: Number(form.get("count")),
        }))
        setSkuId(sku.id)
        catalog.refresh()
      })}>
        <label>Produit <input name="name" placeholder="Ex. : Café moulu 250 g" required maxLength={300} /></label><label>EAN-13 <input name="ean" placeholder="Ex. : 3760123456789" required inputMode="numeric" pattern="[0-9]{13}" /></label>
        <div className="toolbar">
          <label>Quantité <input name="quantity" placeholder="Ex. : 250" required inputMode="decimal" /></label>
          <label>Unité <Select name="unit">{PackUnitSchema.options.map(unit => <option key={unit}>{unit}</option>)}</Select></label>
          <label>Unités par lot <input name="count" placeholder="Ex. : 2" type="number" min={1} required defaultValue={1} /></label>
        </div>
        <button className="primary" disabled={action.pending}>Enregistrer la référence</button><ActionError error={action.error} />
      </form>
    </details>}
    <div className="catalog-columns">
      <section className="ruled-section"><h2>Prix de base du magasin</h2>
        {zone}
        {manage && <form className="work-form" onSubmit={priceAction.submit(async form => {
          const result = await apiRequest<{ baseCents: number }>(`${storePath}/prices`, jsonRequest("POST", {
            skuId, baseCents: Number(form.get("cents")), validFrom: String(form.get("from")), validTo: String(form.get("to")) || null,
          }))
          setSavedPrice(formatCents(result.baseCents))
        })}>
          {skuSelect}<label>Prix en centimes <input name="cents" placeholder="Ex. : 349" type="number" min="1" required /></label>
          <label>Début d’application <input name="from" placeholder="Ex. : 2026-12-01T09:00:00+01:00" required /></label><label>Fin d’application (facultative) <input name="to" placeholder="Ex. : 2026-12-31T20:00:00+01:00" /></label>
          <button className="primary" disabled={priceAction.pending}>Enregistrer le prix</button><ActionError error={priceAction.error} />
          {savedPrice && <p role="status">Prix de base enregistré · {savedPrice}</p>}
        </form>}
      </section>
      <section className="ruled-section"><h2>Promotions</h2>
        <ResourceState resource={promotions} />
        <ul className="data-lines">{promotions.data?.filter(promo => !skuId || promo.skuId === skuId).map(promo => {
          const skuName = catalog.data?.find(item => item.id === promo.skuId)?.productName
          return <li key={promo.id}>
            <strong>{skuName ? `${skuName} · ` : ""}{formatCents(promo.priceCents)} · {promo.kind === "LOYALTY" ? "Fidélité" : "Sans condition"}</strong>
            <p>{promo.conditionText}</p><p>{formatDate(promo.startsAt, store?.timeZone, true)} → {formatDate(promo.endsAt, store?.timeZone, true)}</p>
          </li>
        })}</ul>
        {manage && <form className="work-form" onSubmit={promoAction.submit(async form => {
          await apiRequest(`${storePath}/promotions`, jsonRequest("POST", {
            skuId, kind: String(form.get("kind")), conditionText: String(form.get("condition")) || null,
            priceCents: Number(form.get("cents")), startsAt: String(form.get("start")), endsAt: String(form.get("end")),
          }))
          promotions.refresh()
        })}>
          {skuSelect}<label>Offre <Select name="kind"><option value="UNCONDITIONAL">Sans condition</option><option value="LOYALTY">Fidélité</option></Select></label>
          <label>Condition affichée <input name="condition" placeholder="Ex. : Avec la carte de fidélité" maxLength={300} /></label>
          <label>Prix en centimes <input name="cents" placeholder="Ex. : 349" type="number" min="1" required /></label>
          <label>Début de promotion <input name="start" placeholder="Ex. : 2026-12-01T09:00:00+01:00" required /></label><label>Fin de promotion <input name="end" placeholder="Ex. : 2026-12-31T20:00:00+01:00" required /></label>
          <button className="primary" disabled={promoAction.pending}>Enregistrer la promotion</button><ActionError error={promoAction.error} />
        </form>}
      </section>
    </div>
    <section className="ruled-section"><h2>Prix conservés dans les audits</h2>
      <ResourceState resource={audits} /><ResourceState resource={bays} /><ResourceState resource={captured} />
      <label>Capture <Select value={auditId} onChange={event => setAuditId(event.target.value)}>
        <option value="">Choisir un audit</option>{storeAudits?.map(item => <option key={item.id} value={item.id}>{item.bayCode} · {formatDate(item.capturedAt ?? item.createdAt, store?.timeZone, true)}</option>)}
      </Select></label>
      {captured.data && <p>{seen ? `Prix de base · ${formatCents(seen.expectedPriceCents)}` : "Sélectionnez une référence de l’assortiment photographié."}</p>}
    </section>
  </>
}
