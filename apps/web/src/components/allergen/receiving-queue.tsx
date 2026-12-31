"use client"

import { notifyOperationChange } from "@/lib/operation-telemetry"
import { Select, Summary } from "@/components/workbench/form-controls"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useRef, useState, type FormEvent } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, formatDate, jsonRequest, queryString, workspaceApi } from "@/lib/api"
import { uploadEvidence } from "@/lib/evidence-upload"
import { EvidencePicker } from "../rayon/capture"
import { ActionError, ResourceState, RowLink, Status, Title, useAction, useSelection } from "../workbench/controls"
import { ActionDrawer, CreateDrawer } from "../workbench/create-drawer"
import { EmptyState } from "../workbench/empty-state"
import { EntityFields } from "../workbench/entity-fields"
import { KpiStrip } from "../workbench/kpi-strip"
import { SourceBadge } from "../workbench/source-badge"
import { SupplierEditor, SupplierProductEditor, SupplierSelect } from "./receiving-editors"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { labelStates, type Establishment, type List, type Scan, type Supplier, type SupplierProduct } from "./types"

export function Establishments({ wid }: { wid: string }) {
  const path = `${workspaceApi(wid)}/allergen/establishments`
  const resource = useApiResource<Establishment[]>(path)
  const session = useWorkspaceSession()
  const rows = resource.data?.filter(item => !item.archivedAt)
  const create = session?.capabilities.manage && <CreateDrawer title="Ajouter un établissement" save={async form => {
    await apiRequest(path, jsonRequest("POST", Object.fromEntries(form)))
    resource.refresh()
  }}><EntityFields timeZone /></CreateDrawer>
  return <>
    <Title eyebrow="Traçabilité des étiquettes" actions={!!rows?.length && create}>Établissements</Title><ResourceState resource={resource} />
    {rows?.map(item => <RowLink key={item.id} href={`/allergenscan/w/${wid}/establishments/${item.id}/deliveries`}>
      <span><strong>{item.name}</strong><small>{item.code}</small></span>
    </RowLink>)}
    {rows?.length === 0 && <EmptyState action={create || undefined} href="/espaces?produit=allergenscan">Aucun établissement dans cet espace.</EmptyState>}
  </>
}

export function ReceivingQueue({ wid, eid, history = false }: { wid: string; eid: string; history?: boolean }) {
  const session = useWorkspaceSession()
  const canReceive = session?.capabilities.operate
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
    {canReceive && !history && establishment && <DeliveryForm wid={wid} establishment={establishment}
      suppliers={suppliers.data ?? []} refreshSuppliers={suppliers.refresh} manage={Boolean(session?.capabilities.manage)} />}
    {!canReceive && !history && establishment && <DeliveryLedger path={path} wid={wid} eid={eid} />}
    <ResourceState resource={suppliers} />
    <form className="toolbar" key={`${lot}:${supplierId}`} onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      selection.set({ lot: String(form.get("lot")).trim(), fournisseur: String(form.get("supplier")), curseur: null })
    }}>
      <label>Lot <input name="lot" placeholder="Ex. : BR-261201" defaultValue={lot} maxLength={120} /></label>
      <label>Fournisseur <Select name="supplier" defaultValue={supplierId ?? ""}>
        <option value="">Tous</option>{suppliers.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select></label>
      <button>Filtrer</button>
    </form>
    <ResourceState resource={scans} />
    {scans.data && <KpiStrip metrics={[
      { label: "Étiquettes sur cette page", value: scans.data.items.length },
      { label: "Signées", value: scans.data.items.filter(item => item.revisions?.[0]?.status === "SIGNED").length },
      { label: "À vérifier", value: scans.data.items.filter(item => item.revisions?.[0]?.status === "DRAFT").length },
    ]} />}
    <section className="receiving-ledger" aria-label="Étiquettes enregistrées">
      {scans.data?.items.map(scan => {
        const line = scan.deliveryLine
        const state = scan.revisions?.[0]?.status ?? scan.extractionStatus
        return <RowLink key={scan.id} href={`${base}/labels/${scan.id}`}>
          <span><strong>{line.supplierProduct.name}</strong><small>{line.delivery.supplier.name} · lot {line.lotCode}</small></span>
          <span>{formatDate(line.delivery.receivedAt, line.delivery.establishment.timeZone)}<small>{scan.revisions?.[0] ? `Révision ${scan.revisions[0].number}` : "Révision en attente"}</small></span>
          <Status tone={state === "SIGNED" ? "ok" : state === "FAILED" ? "warning" : "pending"}>{labelStates[state] ?? state}</Status><SourceBadge source={scan.source} />
        </RowLink>
      })}
      {scans.data?.items.length === 0 && <p className="ledger-empty">Aucune étiquette pour ces filtres.</p>}
    </section>
    <div className="toolbar">
      {cursor && <button type="button" onClick={() => selection.set({ curseur: null })}>Première page</button>}
      {scans.data?.nextCursor && <button type="button" onClick={() => selection.set({ curseur: scans.data?.nextCursor })}>Page suivante</button>}
    </div>
  </>
}

function DeliveryForm({ wid, establishment, suppliers, refreshSuppliers, manage }: {
  wid: string; establishment: Establishment; suppliers: Supplier[]; refreshSuppliers: () => void; manage: boolean
}) {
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
  const uploaded = useRef<{ file: File; id: string; keys: Map<string, string> } | null>(null)
  const photoForm = useRef<HTMLFormElement>(null)
  function submitCapture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void capture.run(async () => {
      if (!file || !lineId) return
      if (uploaded.current?.file !== file) {
        const asset = await uploadEvidence(wid, "allergen", file)
        uploaded.current = { file, id: asset.id, keys: new Map() }
      }
      const key = uploaded.current.keys.get(lineId) ?? crypto.randomUUID()
      uploaded.current.keys.set(lineId, key)
      const result = await apiRequest<{ id: string }>(`${path}/delivery-lines/${encodeURIComponent(lineId)}/scans`,
        jsonRequest("POST", { assetId: uploaded.current.id }, { "Idempotency-Key": key }))
      notifyOperationChange(wid)
      router.push(`/allergenscan/w/${wid}/establishments/${establishment.id}/labels/${result.id}`)
    })
  }

  return <section className="ruled-section">
    <div className="toolbar">
      {manage && <SupplierEditor path={path} saved={refreshSuppliers} />}
      {manage && suppliers.some(item => !item.archivedAt) && <SupplierProductEditor path={path} suppliers={suppliers} saved={id => {
        setSupplier(id)
        products.refresh()
      }} />}
      <ActionDrawer title="Enregistrer une livraison" busy={delivery.pending}>{close => <form className="work-form" onSubmit={delivery.submit(async form => {
      const result = await apiRequest<{ lines: typeof lines }>(`${path}/establishments/${establishment.id}/deliveries`, jsonRequest("POST", {
        supplierId, deliveryRef: String(form.get("reference")), receivedAt: String(form.get("receivedAt")),
        lines: Array.from({ length: count }, (_, index) => ({
          supplierProductId: String(form.get(`product-${index}`)), lotCode: String(form.get(`lot-${index}`)),
        })),
      }))
      setLines(result.lines)
      setLineId(result.lines[0]?.id ?? "")
      close()
    })}>
      <SupplierSelect suppliers={suppliers} value={supplierId} onChange={setSupplier} />
      <label>Référence de livraison <input name="reference" placeholder="Ex. : LYON-261201" required maxLength={120} /></label>
      <label>Date de réception avec décalage horaire <input name="receivedAt" required placeholder="2026-12-07T09:00:00+01:00" /></label>
      <ResourceState resource={products} />
      {Array.from({ length: count }, (_, index) => <fieldset key={index}><legend>Ligne {index + 1}</legend>
        <label>Produit fournisseur <Select name={`product-${index}`} required><option value="">Choisir</option>
          {products.data?.filter(item => !item.archivedAt).map(item => <option value={item.id} key={item.id}>{item.name} · {item.supplierRef}</option>)}
        </Select></label>
        <label>Code du lot <input name={`lot-${index}`} placeholder="Ex. : BR-261201" required maxLength={120} /></label>
      </fieldset>)}
      <div className="toolbar"><button type="button" disabled={count >= 200} onClick={() => setCount(count + 1)}>Ajouter une ligne</button>
        {count > 1 && <button type="button" onClick={() => setCount(count - 1)}>Retirer la dernière ligne</button>}
        <button className="primary" disabled={delivery.pending}>Enregistrer la livraison</button>
      </div>
      <ActionError error={delivery.error} />
    </form>}</ActionDrawer>
    </div>
    <DeliveryLedger key={lines[0]?.id} path={path} wid={wid} eid={establishment.id} choose={line => {
      setLines([line])
      setLineId(line.id)
      photoForm.current?.querySelector("input")?.focus()
    }} />
    <h3>Associer une photo à une ligne de livraison</h3>
    <form ref={photoForm} className="work-form" onSubmit={submitCapture}>
      {!!lines.length && <label>Lot de la livraison enregistrée <Select value={lineId} onChange={event => setLineId(event.target.value)}>
        {lines.map(line => <option value={line.id} key={line.id}>{line.lotCode}</option>)}
      </Select></label>}
      {!lines.length && <label>Identifiant de la ligne <input value={lineId} placeholder="Identifiant de la ligne reçue" required onChange={event => setLineId(event.target.value)} /></label>}
      <fieldset disabled={capture.pending}><legend>Photo de l’étiquette</legend><EvidencePicker file={file} choose={setFile} /></fieldset>
      <button className="primary" disabled={!file || !lineId || capture.pending}>Lire l’étiquette</button>
      <ActionError error={capture.error} />
    </form>
  </section>
}

type LedgerLine = { id: string; lotCode: string; supplierProduct: SupplierProduct; scans: { id: string }[] }
type LedgerEntry = { id: string; deliveryRef: string; supplier: Supplier; lines: LedgerLine[] }

function DeliveryLedger({ path, wid, eid, choose }: {
  path: string; wid: string; eid: string; choose?: (line: LedgerLine) => void
}) {
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState<string>()
  const deliveries = useApiResource<List<LedgerEntry>>(open ? `${path}/deliveries${queryString({ establishmentId: eid, cursor })}` : undefined)
  return <details className="work-details" onToggle={event => setOpen(event.currentTarget.open)}>
    <Summary>Registre des livraisons</Summary>
    <ResourceState resource={deliveries} />
    {deliveries.data?.items.length === 0 && <p>Aucune livraison enregistrée.</p>}
    {deliveries.data?.items.map(entry => <section className="ruled-section" key={entry.id}>
      <h3>{entry.deliveryRef} · {entry.supplier.name}</h3>
      {entry.lines.map(line => <div className="toolbar" key={line.id}>
        <span>{line.supplierProduct.name} · Lot {line.lotCode}</span>
        {line.scans[0] && <Link href={`/allergenscan/w/${wid}/establishments/${eid}/labels/${line.scans[0].id}`}>Ouvrir l’étiquette</Link>}
        {choose && <button type="button" onClick={() => choose(line)}>Sélectionner le lot {line.lotCode}</button>}
      </div>)}
    </section>)}
    {cursor && <button type="button" onClick={() => setCursor(undefined)}>Première page</button>}
    {deliveries.data?.nextCursor && <button type="button" onClick={() => setCursor(deliveries.data?.nextCursor ?? undefined)}>Livraisons suivantes</button>}
  </details>
}
