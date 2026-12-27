"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, jsonRequest, workspaceApi } from "@/lib/api"
import { ActionError, ResourceState, Title, useAction, useSelection } from "../workbench/controls"
import { useWorkspaceSession } from "../workbench/workspace-session"
import type { Brand, PromptSet, Revision } from "./types"

export function PromptEditor({ wid, bid }: { wid: string; bid: string }) {
  const session = useWorkspaceSession()
  const manage = session?.capabilities.manage
  const base = `${workspaceApi(wid)}/geo`
  const path = `${base}/brands/${bid}`
  const brand = useApiResource<Brand>(path)
  const sets = useApiResource<PromptSet[]>(`${path}/prompt-sets`)
  const selection = useSelection()
  const action = useAction()
  const selected = sets.data?.find(set => set.id === selection.get("jeu")) ?? sets.data?.[0]
  const revision = selected?.revisions.find(item => item.id === selection.get("revision")) ?? selected?.revisions[0]
  const compared = selected?.revisions.find(item => item.id !== revision?.id && item.id === selection.get("comparer"))
  const back = `/georadar/w/${wid}/brands/${bid}`
  return <>
    <Title eyebrow={brand.data?.name} actions={<Link className="button" href={back}>Retour à la visibilité</Link>}>Jeux de requêtes</Title>
    <ResourceState resource={brand} /><ResourceState resource={sets} />
    {sets.data && <>
      <div className="toolbar">
        {selected && <label>Jeu de requêtes <select value={selected.id} onChange={event => selection.set({ jeu: event.target.value, revision: null, comparer: null })}>
          {sets.data.map(set => <option key={set.id} value={set.id}>{set.name}</option>)}
        </select></label>}
        {revision && <label>Révision <select value={revision.id} onChange={event => selection.set({ revision: event.target.value, comparer: null })}>
          {selected?.revisions.map(item => <option key={item.id} value={item.id}>Révision {item.number}</option>)}
        </select></label>}
      </div>
      {manage && <details className="work-details"><summary>Nouveau jeu de requêtes</summary>
        <form className="work-form" onSubmit={action.submit(async form => {
          const result = await apiRequest<PromptSet>(`${path}/prompt-sets`, jsonRequest("POST", { name: String(form.get("name")) }))
          selection.set({ jeu: result.id, revision: null })
          sets.refresh()
        })}>
          <label>Nom du jeu <input name="name" required minLength={2} maxLength={120} /></label>
          <button className="primary" disabled={action.pending}>Créer le jeu</button><ActionError error={action.error} />
        </form>
      </details>}
      {revision && <section className="ruled-section">
        {selected && selected.revisions.length > 1 && <label>Comparer avec <select value={compared?.id ?? ""}
          onChange={event => selection.set({ comparer: event.target.value })}>
          <option value="">Choisir une révision</option>
          {selected.revisions.filter(item => item.id !== revision.id).map(item => <option key={item.id} value={item.id}>Révision {item.number}</option>)}
        </select></label>}
        <div className="prompt-comparison">
          <section><h2>Révision {revision.number}</h2>
            <ol className="data-lines">{revision.prompts.map(prompt => <li key={prompt.id}>{prompt.text}</li>)}</ol>
          </section>
          {compared && <section><h2>Révision {compared.number}</h2>
            <ol className="data-lines">{compared.prompts.map(prompt => <li key={prompt.id}>{prompt.text}</li>)}</ol>
          </section>}
        </div>
      </section>}
      {session?.capabilities.replay && <Link href="/demo/scenarios/visibility">Ouvrir le jeu de requêtes du scénario Maison Valmont</Link>}
      {manage && selected && !selected.archivedAt && <RevisionForm key={`${selected.id}:${revision?.id}`} initial={revision}
        path={`${base}/prompt-sets/${selected.id}/revisions`}
        saved={id => { selection.set({ revision: id }); sets.refresh() }} />}
    </>}
  </>
}

function RevisionForm({ initial, path, saved }: { initial?: Revision; path: string; saved: (id: string) => void }) {
  const action = useAction()
  return <details className="work-details" open={!initial || undefined}><summary>Nouvelle révision</summary>
    <form className="work-form" onSubmit={action.submit(async form => {
      const prompts = String(form.get("prompts")).split("\n").map(line => line.trim()).filter(Boolean)
      if (prompts.length < 1 || prompts.length > 10 || prompts.some(line => line.length < 5 || line.length > 300) || new Set(prompts).size !== prompts.length) {
        throw new Error("Saisissez 1 à 10 requêtes distinctes de 5 à 300 caractères.")
      }
      const result = await apiRequest<Revision>(path, jsonRequest("POST", { prompts }))
      saved(result.id)
    })}>
      <label>Requêtes en français, une par ligne <textarea required name="prompts" rows={6} defaultValue={initial?.prompts.map(prompt => prompt.text).join("\n")} /></label>
      <button className="primary" disabled={action.pending}>Créer la révision</button><ActionError error={action.error} />
    </form>
  </details>
}

export function ScanAction({ path, href, revision, disabled }: { path: string; href: string; revision?: string; disabled?: boolean }) {
  const action = useAction()
  const router = useRouter()
  return <div>
    <button type="button" className="primary" disabled={!revision || disabled || action.pending} onClick={() => void action.run(async () => {
      const storageKey = `geo-admission:${path}:${revision}`
      const key = sessionStorage.getItem(storageKey) ?? crypto.randomUUID()
      sessionStorage.setItem(storageKey, key)
      const run = await apiRequest<{ id: string }>(path, jsonRequest("POST", { promptRevisionId: revision }, { "Idempotency-Key": key }))
      sessionStorage.removeItem(storageKey)
      router.push(`${href}/${run.id}`)
    })}>Lancer une analyse en direct</button>
    <ActionError error={action.error} />
    {!revision && <p>Une révision est nécessaire pour lancer une analyse.</p>}
  </div>
}
