"use client"

import { Select } from "@/components/workbench/form-controls"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, formatDate, jsonRequest, workspaceApi } from "@/lib/api"
import { ResourceState, RowLink, Status, Title, useSelection } from "../workbench/controls"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { CreateDrawer } from "../workbench/create-drawer"
import { EmptyState } from "../workbench/empty-state"
import { EntityFields } from "../workbench/entity-fields"
import { SourceBadge } from "../workbench/source-badge"
import { BayCapture } from "./capture"
import { outcomes, type Audit, type Bay, type Store } from "./types"

export function Stores({ wid, storeId }: { wid: string; storeId?: string }) {
  const path = `${workspaceApi(wid)}/rayon`
  const base = `/rayonpulse/w/${wid}`
  const stores = useApiResource<Store[]>(`${path}/stores`)
  const store = stores.data?.find(item => item.id === storeId)
  const bays = useApiResource<Bay[]>(storeId ? `${path}/stores/${storeId}/bays` : undefined)
  const router = useRouter()
  const session = useWorkspaceSession()
  const storeAction = session?.capabilities.manage && <CreateDrawer title="Ajouter un magasin" save={async form => {
    const created = await apiRequest<Store>(`${path}/stores`, jsonRequest("POST", Object.fromEntries(form)))
    stores.refresh()
    router.push(`${base}/stores/${created.id}`)
  }}><EntityFields timeZone /></CreateDrawer>
  const bayAction = session?.capabilities.manage && store && <CreateDrawer title="Ajouter une baie" save={async form => {
    await apiRequest(`${path}/stores/${store.id}/bays`, jsonRequest("POST", Object.fromEntries(form)))
    bays.refresh()
  }}><EntityFields /></CreateDrawer>
  return <>
    <Title eyebrow="Contrôle des rayons" actions={!storeId && !!stores.data?.length && storeAction}>{store?.name ?? "Magasins"}</Title>
    <ResourceState resource={stores} /><ResourceState resource={bays} />
    {!storeId ? <div className="shelf-index">
      {stores.data?.map(item => <RowLink href={`${base}/stores/${item.id}`} key={item.id}><span><strong>{item.name}</strong><small>{item.code}</small></span></RowLink>)}
      {stores.data?.length === 0 && <EmptyState action={storeAction || undefined} href="/espaces?produit=rayonpulse">Aucun magasin dans cet espace.</EmptyState>}
    </div> : <>
      {store && <div className="toolbar">
        <label>Choisir un magasin <Select value={store.id} onChange={event => router.push(`${base}/stores/${event.target.value}`)}>
          {stores.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select></label>
        <Link className="button" href={`${base}/stores/${store.id}/catalog`}>Catalogue et règles tarifaires</Link>
        <Link className="button" href={`${base}/stores/${store.id}/tasks`}>Tâches du magasin</Link>
      </div>}
      <section className="ruled-section"><header className="work-title"><h2>Baies du magasin</h2>{!!bays.data?.length && bayAction}</header>
        <div className="shelf-index">
          {bays.data?.map(bay => <RowLink href={`${base}/bays/${bay.id}?magasin=${bay.storeId}`} key={bay.id}><span><strong>{bay.name}</strong><small>Baie {bay.code}</small></span></RowLink>)}
          {bays.data?.length === 0 && <EmptyState action={bayAction || undefined} href={`${base}/stores`}>Aucune baie enregistrée.</EmptyState>}
        </div>
      </section>
    </>}
  </>
}

export function BayWorkbench({ wid, bid }: { wid: string; bid: string }) {
  const canCapture = useWorkspaceSession()?.capabilities.operate
  const path = `${workspaceApi(wid)}/rayon`
  const base = `/rayonpulse/w/${wid}`
  const selection = useSelection()
  const storeId = selection.get("magasin")
  const stores = useApiResource<Store[]>(`${path}/stores`)
  const bays = useApiResource<Bay[]>(storeId ? `${path}/stores/${storeId}/bays` : undefined)
  const audits = useApiResource<Audit[]>(`${path}/audits`)
  const rows = audits.data?.filter(item => item.bayId === bid)
  const store = stores.data?.find(item => item.id === storeId)
  const bay = bays.data?.find(item => item.id === bid)
  return <>
    <Title eyebrow={store?.name ?? "Contrôle de rayon"} actions={<Link className="button" href={storeId ? `${base}/stores/${storeId}` : `${base}/stores`}>Choisir une baie</Link>}>
      {bay?.name ?? (rows?.[0] ? `Baie ${rows[0].bayCode}` : "Audit de baie")}
    </Title>
    <ResourceState resource={audits} /><ResourceState resource={bays} />
    {canCapture && (audits.data || bay) && <BayCapture wid={wid} bid={bid} />}
    <section className="ruled-section"><h2>Audits de la baie</h2>
      {rows?.map(item => <RowLink key={item.id} href={storeId ? `${base}/stores/${storeId}/audits/${item.id}` : `${base}/audits/${item.id}`}>
        <span>{formatDate(item.capturedAt ?? item.createdAt, store?.timeZone, true)}</span>
        <Status tone={item.extractionStatus === "FAILED" ? "warning" : ["REVIEWED", "CLEAR", "NO_FINDINGS"].includes(item.reviewStatus) ? "ok" : "pending"}>
          {outcomes[item.extractionStatus === "COMPLETE" ? item.reviewStatus : item.extractionStatus] ?? (item.extractionStatus === "COMPLETE" ? item.reviewStatus : item.extractionStatus)}
        </Status><SourceBadge source={item.source} />
      </RowLink>)}
      {rows?.length === 0 && <p>Aucun audit enregistré pour cette baie.</p>}
    </section>
  </>
}
