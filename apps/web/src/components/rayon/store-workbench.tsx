"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useApiResource } from "@/hooks/use-api-resource"
import { formatDate, workspaceApi } from "@/lib/api"
import { ResourceState, RowLink, Status, Title, useSelection } from "../workbench/controls"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { BayCapture } from "./capture"
import { outcomes, type Audit, type Bay, type Store } from "./types"

export function Stores({ wid, storeId }: { wid: string; storeId?: string }) {
  const path = `${workspaceApi(wid)}/rayon`
  const base = `/rayonpulse/w/${wid}`
  const stores = useApiResource<Store[]>(`${path}/stores`)
  const store = stores.data?.find(item => item.id === storeId)
  const bays = useApiResource<Bay[]>(storeId ? `${path}/stores/${storeId}/bays` : undefined)
  const router = useRouter()
  return <>
    <Title eyebrow="Contrôle des rayons">{store?.name ?? "Magasins"}</Title>
    <ResourceState resource={stores} /><ResourceState resource={bays} />
    {!storeId ? <div className="shelf-index">
      {stores.data?.map(item => <RowLink href={`${base}/stores/${item.id}`} key={item.id}><span><strong>{item.name}</strong><small>{item.code}</small></span></RowLink>)}
      {stores.data?.length === 0 && <p>Aucun magasin dans cet espace.</p>}
    </div> : <>
      {store && <div className="toolbar">
        <label>Choisir un magasin <select value={store.id} onChange={event => router.push(`${base}/stores/${event.target.value}`)}>
          {stores.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <Link className="button" href={`${base}/stores/${store.id}/catalog`}>Catalogue et règles tarifaires</Link>
        <Link className="button" href={`${base}/stores/${store.id}/tasks`}>Tâches du magasin</Link>
      </div>}
      <section className="ruled-section"><h2>Baies du magasin</h2>
        <div className="shelf-index">
          {bays.data?.map(bay => <RowLink href={`${base}/bays/${bay.id}?magasin=${bay.storeId}`} key={bay.id}><span><strong>{bay.name}</strong><small>Baie {bay.code}</small></span></RowLink>)}
          {bays.data?.length === 0 && <p>Aucune baie enregistrée.</p>}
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
        <Status tone={item.extractionStatus === "FAILED" ? "warning" : item.reviewStatus === "REVIEWED" ? "ok" : "pending"}>
          {outcomes[item.extractionStatus === "COMPLETE" ? item.reviewStatus : item.extractionStatus] ?? item.reviewStatus}{item.source === "REPLAY" && " · Rejeu"}
        </Status>
      </RowLink>)}
      {rows?.length === 0 && <p>Aucun audit enregistré pour cette baie.</p>}
    </section>
  </>
}
