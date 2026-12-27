"use client"

import { useRouter } from "next/navigation"
import { useRef, useState, type FormEvent } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, formatDate, jsonRequest, queryString, workspaceApi } from "@/lib/api"
import { uploadEvidence } from "@/lib/evidence-upload"
import { EvidencePicker } from "../rayon/capture"
import { ActionError, ResourceState, RowLink, Status, Title, useAction, useSelection } from "../workbench/controls"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { labelStates, type Establishment, type List, type Scan, type Supplier, type SupplierProduct } from "./types"

export function Establishments({ wid }: { wid: string }) {
  const resource = useApiResource<Establishment[]>(`${workspaceApi(wid)}/allergen/establishments`)
  return <>
    <Title eyebrow="Traçabilité des étiquettes">Établissements</Title><ResourceState resource={resource} />
    {resource.data?.filter(item => !item.archivedAt).map(item => <RowLink key={item.id} href={`/allergenscan/w/${wid}/establishments/${item.id}/deliveries`}>
      <span><strong>{item.name}</strong><small>{item.code}</small></span>
    </RowLink>)}
    {resource.data?.length === 0 && <p>Aucun établissement dans cet espace.</p>}
  </>
}

export function ReceivingQueue({ wid, eid, history = false }: { wid: string; eid: string; history?: boolean }) {
  const canReceive = useWorkspaceSession()?.capabilities.operate
  const base = `/allergenscan/w/${wid}/establishments/${eid}`
  const path = `${workspaceApi(wid)}/allergen`
  const selection = useSelection()
  const cursor = selection.get("curseur")
  const lot = selection.get("lot")
  const supplierId = selection.get("fournisseur")
  const establishments = useApiResource<Establishment[]>(`${path}/establishments`)
  const suppliers = useApiResource<Supplier[]>(`${path}/suppliers`)
  const establishment = establishments.data?.find(item => item.id === eid)
  const scans = useApiResource<List<Scan>>(`${path}/scans${queryString({ establishmentId: eid, cursor, lotCode: lot, supplierId })}`)
  return <>
    <Title eyebrow={establishment?.name}>{history ? "Historique des étiquettes" : "Réceptions"}</Title>
    <ResourceState resource={establishments} />
    <form className="toolbar" key={`${lot}:${supplierId}`} onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      selection.set({ lot: String(form.get("lot")).trim(), fournisseur: String(form.get("supplier")), curseur: null })
    }}>
      <label>Lot <input name="lot" defaultValue={lot} maxLength={120} /></label>
      <label>Fournisseur <select name="supplier" defaultValue={supplierId ?? ""}>
        <option value="">Tous</option>{suppliers.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <button>Filtrer</button>
    </form>
    <ResourceState resource={scans} />
    <section className="receiving-ledger" aria-label="Étiquettes enregistrées">
      {scans.data?.items.map(scan => {
        const line = scan.deliveryLine
        const state = scan.revisions?.[0]?.status ?? scan.extractionStatus
        return <RowLink key={scan.id} href={`${base}/labels/${scan.id}`}>
          <span><strong>{line.supplierProduct.name}</strong><small>{line.delivery.supplier.name} · lot {line.lotCode}</small></span>
          <span>{formatDate(line.delivery.receivedAt, line.delivery.establishment.timeZone)}<small>{scan.revisions?.[0] ? `Révision ${scan.revisions[0].number}` : "Révision en attente"}</small></span>
          <Status tone={state === "SIGNED" ? "ok" : state === "FAILED" ? "warning" : "pending"}>{labelStates[state] ?? state}{scan.source === "REPLAY" && " · Rejeu"}</Status>
        </RowLink>
      })}
      {scans.data?.items.length === 0 && <p>Aucune étiquette pour ces filtres.</p>}
    </section>
    <div className="toolbar">
      {cursor && <button type="button" onClick={() => selection.set({ curseur: null })}>Première page</button>}
      {scans.data?.nextCursor && <button type="button" onClick={() => selection.set({ curseur: scans.data?.nextCursor })}>Page suivante</button>}
    </div>
    {canReceive && !history && establishment && <DeliveryForm wid={wid} establishment={establishment} suppliers={suppliers.data ?? []} />}
  </>
}

function DeliveryForm({ wid, establishment, suppliers }: { wid: string; establishment: Establishment; suppliers: Supplier[] }) {
  const path = `${workspaceApi(wid)}/allergen`
  const [supplierId, setSupplier] = useState("")
  const products = useApiResource<SupplierProduct[]>(supplierId ? `${path}/suppliers/${supplierId}/products` : undefined)
  const [lines, setLines] = useState<{ id: string; lotCode: string }[]>([])
  const [lineId, setLineId] = useState("")
  const [file, setFile] = useState<File>()
  const [count, setCount] = useState(1)
  const delivery = useAction()
  const capture = useAction()
  const router = useRouter()
  const uploaded = useRef<{ file: File; id: string } | null>(null)
  function submitCapture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void capture.run(async () => {
      if (!file || !lineId) return
      if (uploaded.current?.file !== file) {
        const asset = await uploadEvidence(wid, "allergen", file)
        uploaded.current = { file, id: asset.id }
      }
      const result = await apiRequest<{ id: string }>(`${path}/delivery-lines/${encodeURIComponent(lineId)}/scans`,
        jsonRequest("POST", { assetId: uploaded.current.id }))
      router.push(`/allergenscan/w/${wid}/establishments/${establishment.id}/labels/${result.id}`)
    })
  }

  return <section className="ruled-section">
    <h2>Enregistrer une livraison</h2>
    <form className="work-form" onSubmit={delivery.submit(async form => {
      const result = await apiRequest<{ lines: typeof lines }>(`${path}/establishments/${establishment.id}/deliveries`, jsonRequest("POST", {
        supplierId, deliveryRef: String(form.get("reference")), receivedAt: String(form.get("receivedAt")),
        lines: Array.from({ length: count }, (_, index) => ({
          supplierProductId: String(form.get(`product-${index}`)), lotCode: String(form.get(`lot-${index}`)),
        })),
      }))
      setLines(result.lines)
      setLineId(result.lines[0]?.id ?? "")
    })}>
      <label>Fournisseur <select required value={supplierId} onChange={event => setSupplier(event.target.value)}>
        <option value="">Choisir</option>{suppliers.filter(item => !item.archivedAt).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>Référence de livraison <input name="reference" required maxLength={120} /></label>
      <label>Date de réception avec décalage horaire <input name="receivedAt" required placeholder="2026-12-07T09:00:00+01:00" /></label>
      <ResourceState resource={products} />
      {Array.from({ length: count }, (_, index) => <fieldset key={index}><legend>Ligne {index + 1}</legend>
        <label>Produit fournisseur <select name={`product-${index}`} required><option value="">Choisir</option>
          {products.data?.filter(item => !item.archivedAt).map(item => <option value={item.id} key={item.id}>{item.name} · {item.supplierRef}</option>)}
        </select></label>
        <label>Code du lot <input name={`lot-${index}`} required maxLength={120} /></label>
      </fieldset>)}
      <div className="toolbar"><button type="button" disabled={count >= 200} onClick={() => setCount(count + 1)}>Ajouter une ligne</button>
        {count > 1 && <button type="button" onClick={() => setCount(count - 1)}>Retirer la dernière ligne</button>}
        <button className="primary" disabled={delivery.pending}>Enregistrer la livraison</button>
      </div>
      <ActionError error={delivery.error} />
    </form>
    <h3>Associer une photo à une ligne de livraison</h3>
    <form className="work-form" onSubmit={submitCapture}>
      {!!lines.length && <label>Lot de la livraison enregistrée <select value={lineId} onChange={event => setLineId(event.target.value)}>
        {lines.map(line => <option value={line.id} key={line.id}>{line.lotCode}</option>)}
      </select></label>}
      <label>Identifiant de la ligne <input value={lineId} required onChange={event => setLineId(event.target.value)} /></label>
      <fieldset disabled={capture.pending}><legend>Photo de l’étiquette</legend><EvidencePicker file={file} choose={setFile} /></fieldset>
      <button className="primary" disabled={!file || !lineId || capture.pending}>Lire l’étiquette</button>
      <ActionError error={capture.error} />
    </form>
  </section>
}
