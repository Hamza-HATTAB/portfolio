"use client"

import { EU_ALLERGEN_LABELS_FR } from "@portfolio/contracts"
import { AlertCircle, Check, Eye, Minus } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiErrorMessage, apiRequest, downloadApiFile, formatDate, queryString, workspaceApi } from "@/lib/api"
import { ActionError, Inspector, ResourceState, Status, Title, useAction, useSelection } from "../workbench/controls"
import { DishEditor } from "./dish-editor"
import { LabelIdentity, LabelWording } from "./source-inspector"
import { labelStates, sections, type Cell, type Evidence, type List, type Matrix, type Scan, type ScanDetail } from "./types"

export function cellText(cell: Cell) {
  return [
    cell.contains && "Contient",
    cell.mayContain && "Traces possibles",
    cell.unresolved && "À vérifier",
  ].filter(Boolean).join(" · ") || cell.blankLabel || "Non renseigné"
}

export function CellStatus({ cell }: { cell: Cell }) {
  const Icon = cell.unresolved ? AlertCircle : cell.contains ? Check : cell.mayContain ? Eye : Minus
  return <span className="matrix-state"><Icon size={15} aria-hidden /><span>{cellText(cell)}</span></span>
}

export function MenuMatrix({ wid, eid }: { wid: string; eid: string }) {
  const base = `${workspaceApi(wid)}/allergen`
  const path = `${base}/establishments/${eid}/matrix`
  const selection = useSelection()
  const asOf = selection.get("asOf")
  const category = selection.get("categorie")
  const cursor = selection.get("curseur")
  const audience = selection.get("vue") === "salle" ? "salle" : "interne"
  const resource = useApiResource<Matrix>(`${path}${queryString({ asOf, category, cursor })}`)
  const action = useAction()
  const data = resource.data
  const rows = data?.items ?? []
  const selectedDish = rows.find(item => item.dishId === selection.get("plat"))
  const selectedCell = selectedDish?.cells.find(cell => cell.category === selection.get("allergene"))
  const [position, setPosition] = useState({ row: 0, col: 0 })
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const edit = selection.get("modifier")
  const editingDish = rows.find(item => item.dishId === edit)

  function navigate(event: KeyboardEvent<HTMLButtonElement>, row: number, col: number) {
    const last = (data?.categories.length ?? 1) - 1
    const offsets: Record<string, { row: number; col: number }> = {
      ArrowLeft: { row, col: col - 1 }, ArrowRight: { row, col: col + 1 },
      ArrowUp: { row: row - 1, col }, ArrowDown: { row: row + 1, col },
      Home: { row: event.ctrlKey ? 0 : row, col: 0 }, End: { row: event.ctrlKey ? rows.length - 1 : row, col: last },
    }
    const target = offsets[event.key]
    if (!target) return
    event.preventDefault()
    const nextRow = Math.max(0, Math.min(rows.length - 1, target.row))
    const nextCol = Math.max(0, Math.min(last, target.col))
    buttons.current.get(`${nextRow}:${nextCol}`)?.focus()
  }

  return <>
    <Title eyebrow={data?.establishment.name}>{audience === "salle" ? "Information allergènes en salle" : "Matrice du menu"}</Title>
    <div className="toolbar matrix-tools">
      <button type="button" aria-pressed={audience === "interne"} onClick={() => selection.set({ vue: null })}>Vue interne</button>
      <button type="button" aria-pressed={audience === "salle"} onClick={() => selection.set({ vue: "salle", plat: null, allergene: null, modifier: null })}>Vue salle</button>
      <button type="button" disabled={!data || action.pending} onClick={() => void action.run(() =>
        downloadApiFile(`${path}/export.csv${queryString({ asOf: asOf ?? data?.asOf, category })}`, "matrice-allergenes.csv")
      )}>Exporter CSV</button>
      {audience === "interne" && !asOf && data && <button className="primary" type="button" onClick={() => selection.set({ modifier: "nouveau", plat: null, allergene: null })}>Ajouter un plat</button>}
    </div>
    <form className="toolbar" key={`${asOf}:${category}`} onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const date = String(form.get("snapshot"))
      selection.set({ asOf: date ? new Date(`${date}Z`).toISOString() : null, categorie: String(form.get("category")).trim(), curseur: null, plat: null, allergene: null, modifier: null })
    }}>
      <label>Date du relevé (UTC) <input name="snapshot" type="datetime-local" defaultValue={asOf?.slice(0, 16)} /></label>
      <label>Catégorie <input name="category" defaultValue={category} maxLength={120} /></label>
      <button>Afficher le relevé</button>
      {asOf && <button type="button" onClick={() => selection.set({ asOf: null, curseur: null, plat: null, allergene: null })}>Revenir au menu actuel</button>}
    </form>
    <ResourceState resource={resource} /><ActionError error={action.error} />
    {data && <>
      <p className="matrix-date">Relevé du {formatDate(data.asOf, data.establishment.timeZone, true)} · {data.establishment.timeZone}</p>
      {!!rows.length && <div className="table-scroll menu-scroll">
        <table className="menu-table">
          <caption className="sr-only">Allergènes déclarés par plat</caption>
          <thead><tr><th scope="col" className="dish-column">Plat</th>{data.categories.map(value => <th key={value} scope="col">{EU_ALLERGEN_LABELS_FR[value]}</th>)}</tr></thead>
          <tbody>{rows.map((dish, row) => <tr key={dish.dishId}>
            <th scope="row" className="dish-column"><strong>{dish.dishName}</strong><small>{dish.dishCategory} · r{dish.dishRevisionNumber}</small>
              {audience === "interne" && <><Status tone={dish.status === "REVIEW_REQUIRED" ? "warning" : "ok"}>{labelStates[dish.status] ?? dish.status}</Status>
                {!asOf && <button type="button" className="edit-dish" aria-label={`Modifier ${dish.dishName}`} onClick={() => selection.set({ modifier: dish.dishId, plat: null, allergene: null })}>Modifier</button>}</>}
            </th>
            {dish.cells.map((cell, col) => <td key={cell.category}>
              {audience === "salle" ? <CellStatus cell={cell} /> : <button type="button" className="matrix-cell"
                tabIndex={(Math.min(position.row, rows.length - 1) === row && position.col === col) ? 0 : -1}
                ref={node => { if (node) buttons.current.set(`${row}:${col}`, node); else buttons.current.delete(`${row}:${col}`) }}
                aria-label={`${dish.dishName} · ${EU_ALLERGEN_LABELS_FR[cell.category]} · ${cellText(cell)}`}
                aria-pressed={selectedDish?.dishId === dish.dishId && selectedCell?.category === cell.category}
                onFocus={() => setPosition({ row, col })} onKeyDown={event => navigate(event, row, col)}
                onClick={() => selection.set({ plat: dish.dishId, allergene: cell.category, modifier: null })}><CellStatus cell={cell} /></button>}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>}
      {!rows.length && <p>Aucune recette publiée sur cette page du relevé.</p>}
      <div className="toolbar">
        {cursor && <button type="button" onClick={() => selection.set({ curseur: null, plat: null, allergene: null })}>Première page</button>}
        {data.nextCursor && <button type="button" onClick={() => selection.set({ curseur: data.nextCursor, asOf: asOf ?? data.asOf, plat: null, allergene: null })}>Page suivante</button>}
      </div>
      {audience === "interne" && selectedDish && selectedCell && <div className="matrix-inspector">
        <Inspector title={`${selectedDish.dishName} · ${EU_ALLERGEN_LABELS_FR[selectedCell.category]}`}
          close={() => selection.set({ plat: null, allergene: null })}>
          <CellEvidence key={`${selectedDish.dishRevisionId}:${selectedCell.category}`} cell={selectedCell} base={base} wid={wid} eid={eid} />
        </Inspector>
      </div>}
      {audience === "interne" && !asOf && (editingDish || edit === "nouveau") && <Inspector drawer title={editingDish ? `Modifier ${editingDish.dishName}` : "Ajouter un plat"}
        close={() => selection.set({ modifier: null })}>
        <DishEditor key={edit} dish={editingDish} base={base} eid={eid} saved={() => { selection.set({ modifier: null }); resource.refresh() }} />
      </Inspector>}
    </>}
  </>
}

type EvidenceResult = { detail: ScanDetail; evidence: Evidence[] }

function CellEvidence({ cell, base, eid, wid }: { cell: Cell; base: string; eid: string; wid: string }) {
  const [result, setResult] = useState<{ matches: EvidenceResult[]; missing: number; error?: string }>()
  useEffect(() => {
    if (!cell.evidenceIds.length) return
    const controller = new AbortController()
    const { signal } = controller
    async function resolve() {
      const remaining = new Set(cell.evidenceIds)
      const matches: EvidenceResult[] = []
      const seen = new Set<string>()
      let cursor: string | undefined
      try {
        do {
          const list = await apiRequest<List<Scan>>(`${base}/scans${queryString({ establishmentId: eid, cursor, status: "COMPLETE" })}`, { signal })
          for (let offset = 0; offset < list.items.length && remaining.size; offset += 6) {
            const batch = await Promise.all(list.items.slice(offset, offset + 6).map(row => apiRequest<ScanDetail>(`${base}/scans/${row.id}`, { signal })))
            for (const detail of batch) {
              if (detail.scan.establishmentId !== eid) continue
              const evidence = detail.evidence.filter(item => remaining.delete(item.id))
              if (evidence.length) matches.push({ detail, evidence })
            }
          }
          cursor = list.nextCursor ?? undefined
          if (cursor && seen.has(cursor)) throw new Error("La pagination des sources s’est interrompue.")
          if (cursor) seen.add(cursor)
        } while (cursor && remaining.size)
        if (!signal.aborted) setResult({ matches, missing: remaining.size })
      } catch (error) {
        if (!signal.aborted) setResult({ matches, missing: remaining.size, error: apiErrorMessage(error) })
      }
    }
    void resolve()
    return () => controller.abort()
  }, [base, eid, cell])
  return <div className="evidence-stack">
    <CellStatus cell={cell} />
    {!!cell.specificSubstances.length && <p>{cell.specificSubstances.join(", ")}</p>}
    {!!cell.evidenceIds.length && !result && <p role="status">Recherche des citations de l’étiquette…</p>}
    {result?.matches.map(({ detail, evidence }) => <section key={detail.scan.id} className="evidence-stack">
      <LabelIdentity detail={detail} />
      {(["INGREDIENT", "PRECAUTIONARY", "OTHER"] as const).map(section => {
        const quotes = evidence.filter(item => item.section === section)
        return quotes.length ? <div key={section}><h3>{sections[section]}</h3>
          {quotes.map(item => <blockquote key={item.id}><mark>{item.originalQuote}</mark></blockquote>)}
        </div> : null
      })}
      <LabelWording text={detail.currentRevision?.correctedSections ?? detail.scan.rawSections ?? {}} evidence={evidence} />
      <Link href={`/allergenscan/w/${wid}/establishments/${eid}/labels/${detail.scan.id}`}>Ouvrir la fiche source</Link>
    </section>)}
    {result?.error && <p role="alert">{result.error}</p>}
    {!!result?.missing && <p className="notice">Le texte de {result.missing} preuve{result.missing > 1 ? "s" : ""} n’est pas disponible dans les révisions consultables.</p>}
  </div>
}
