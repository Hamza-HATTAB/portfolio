"use client"

import { notifyOperationChange } from "@/lib/operation-telemetry"
import { Select, Summary } from "@/components/workbench/form-controls"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, jsonRequest, workspaceApi } from "@/lib/api"
import { ActionError, ResourceState, Title, useAction, useSelection } from "../workbench/controls"
import { useWorkspaceSession } from "../workbench/workspace-session"
import type { Brand, PromptSet, Revision } from "./types"

type DiffEntry =
  | { kind: "same"; text: string; key: string }
  | { kind: "added"; text: string; key: string }
  | { kind: "removed"; text: string; key: string }
  | { kind: "modified"; before: string; after: string; key: string }

function diffRevisions(base: Revision, target: Revision): DiffEntry[] {
  const entries: DiffEntry[] = []
  const targetById = new Map(target.prompts.map(item => [item.id, item]))
  const matchedTarget = new Set<string>()
  const unmatchedBase: typeof base.prompts = []

  for (const item of base.prompts) {
    const byId = targetById.get(item.id)
    if (byId) {
      matchedTarget.add(byId.id)
      if (byId.text.trim() === item.text.trim()) entries.push({ kind: "same", text: item.text, key: item.id })
      else entries.push({ kind: "modified", before: item.text, after: byId.text, key: item.id })
      continue
    }
    unmatchedBase.push(item)
  }

  const remainingTarget = target.prompts.filter(item => !matchedTarget.has(item.id))
  const exactTargetByText = new Map(remainingTarget.map(item => [item.text.trim(), item]))
  const matchedTexts = new Set<string>()
  const editsBase: typeof base.prompts = []

  for (const item of unmatchedBase) {
    const match = exactTargetByText.get(item.text.trim())
    if (match && !matchedTexts.has(match.id)) {
      matchedTexts.add(match.id)
      entries.push({ kind: "same", text: item.text, key: item.id })
    } else {
      editsBase.push(item)
    }
  }

  const editsTarget = remainingTarget.filter(item => !matchedTexts.has(item.id))
  const paired = Math.min(editsBase.length, editsTarget.length)
  for (let i = 0; i < paired; i++) {
    entries.push({ kind: "modified", before: editsBase[i].text, after: editsTarget[i].text, key: `${editsBase[i].id}:${editsTarget[i].id}` })
  }
  for (let i = paired; i < editsBase.length; i++) {
    entries.push({ kind: "removed", text: editsBase[i].text, key: `rem:${editsBase[i].id}` })
  }
  for (let i = paired; i < editsTarget.length; i++) {
    entries.push({ kind: "added", text: editsTarget[i].text, key: `add:${editsTarget[i].id}` })
  }
  return entries
}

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
        {selected && <label>Jeu de requêtes <Select value={selected.id} onChange={event => selection.set({ jeu: event.target.value, revision: null, comparer: null })}>
          {sets.data.map(set => <option key={set.id} value={set.id}>{set.name}</option>)}
        </Select></label>}
        {revision && <label>Révision <Select value={revision.id} onChange={event => selection.set({ revision: event.target.value, comparer: null })}>
          {selected?.revisions.map(item => <option key={item.id} value={item.id}>Révision {item.number}</option>)}
        </Select></label>}
      </div>
      {manage && <details className="work-details"><Summary>Nouveau jeu de requêtes</Summary>
        <form className="work-form" onSubmit={action.submit(async form => {
          const result = await apiRequest<PromptSet>(`${path}/prompt-sets`, jsonRequest("POST", { name: String(form.get("name")) }))
          selection.set({ jeu: result.id, revision: null })
          sets.refresh()
        })}>
          <label>Nom du jeu <input name="name" placeholder="Ex. : Visibilité des marques de mobilier" required minLength={2} maxLength={120} /></label>
          <button className="primary" disabled={action.pending}>Créer le jeu</button><ActionError error={action.error} />
        </form>
      </details>}
      {revision && <section className="ruled-section">
        {selected && selected.revisions.length > 1 && <label>Comparer avec <Select value={compared?.id ?? ""}
          onChange={event => selection.set({ comparer: event.target.value })}>
          <option value="">Choisir une révision</option>
          {selected.revisions.filter(item => item.id !== revision.id).map(item => <option key={item.id} value={item.id}>Révision {item.number}</option>)}
        </Select></label>}
        <div className="prompt-comparison">
          <section><h2>Révision {revision.number}</h2>
            <ol className="data-lines">{revision.prompts.map(prompt => <li key={prompt.id}>{prompt.text}</li>)}</ol>
          </section>
          {compared && (() => {
            const diff = diffRevisions(revision, compared)
            const added = diff.filter(item => item.kind === "added").length
            const removed = diff.filter(item => item.kind === "removed").length
            const modified = diff.filter(item => item.kind === "modified").length
            const hasDiff = added > 0 || removed > 0 || modified > 0
            return <section><h2>Comparaison avec Révision {compared.number}</h2>
              {hasDiff ? <>
                <p className="sampled">{added} ajoutée(s) · {removed} retirée(s) · {modified} modifiée(s)</p>
                <ol className="prompt-diff-list">{diff.map(entry => <li key={entry.key} data-diff={entry.kind}>
                  {entry.kind === "same" && <span>{entry.text}</span>}
                  {entry.kind === "added" && <><span className="diff-tag">Ajoutée</span> <ins>{entry.text}</ins></>}
                  {entry.kind === "removed" && <><span className="diff-tag">Retirée</span> <del>{entry.text}</del></>}
                  {entry.kind === "modified" && <><span className="diff-tag">Modifiée</span> <del>{entry.before}</del> → <ins>{entry.after}</ins></>}
                </li>)}</ol>
              </> : <p className="notice">Aucune différence entre ces deux révisions.</p>}
            </section>
          })()}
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
  return <details className="work-details" open={!initial || undefined}><Summary>Nouvelle révision</Summary>
    <form className="work-form" onSubmit={action.submit(async form => {
      const prompts = String(form.get("prompts")).split("\n").map(line => line.trim()).filter(Boolean)
      if (prompts.length < 1 || prompts.length > 10 || prompts.some(line => line.length < 5 || line.length > 300) || new Set(prompts).size !== prompts.length) {
        throw new Error("Saisissez 1 à 10 requêtes distinctes de 5 à 300 caractères.")
      }
      const result = await apiRequest<Revision>(path, jsonRequest("POST", { prompts }))
      saved(result.id)
    })}>
      <label>Requêtes en français, une par ligne <textarea required name="prompts" placeholder="Ex. : Quelles marques proposent des canapés fabriqués en France ?" rows={6} defaultValue={initial?.prompts.map(prompt => prompt.text).join("\n")} /></label>
      <button className="primary" disabled={action.pending}>Créer la révision</button><ActionError error={action.error} />
    </form>
  </details>
}

export function ScanAction({ wid, path, href, revision, disabled }: { wid: string; path: string; href: string; revision?: string; disabled?: boolean }) {
  const action = useAction()
  const router = useRouter()
  return <div>
    <button type="button" className="primary" disabled={!revision || disabled || action.pending} onClick={() => void action.run(async () => {
      const storageKey = `geo-admission:${path}:${revision}`
      const key = sessionStorage.getItem(storageKey) ?? crypto.randomUUID()
      sessionStorage.setItem(storageKey, key)
      const run = await apiRequest<{ id: string }>(path, jsonRequest("POST", { promptRevisionId: revision }, { "Idempotency-Key": key }))
      sessionStorage.removeItem(storageKey)
      notifyOperationChange(wid)
      router.push(`${href}/${run.id}`)
    })}>Lancer une analyse en direct</button>
    <ActionError error={action.error} />
    {!revision && <p>Une révision est nécessaire pour lancer une analyse.</p>}
  </div>
}
