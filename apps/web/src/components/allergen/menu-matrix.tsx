"use client"

import { Summary } from "@/components/workbench/form-controls"
import { EU_ALLERGEN_LABELS_FR } from "@portfolio/contracts"
import { AlertCircle, Check, Eye } from "lucide-react"
import Link from "next/link"
import { useRef, useState, type KeyboardEvent } from "react"
import { formatOperatorName, sourceLabelsFr } from "@/lib/presentation-fr"
import { useApiResource } from "@/hooks/use-api-resource"
import { downloadApiFile, formatDate, queryString, workspaceApi } from "@/lib/api"
import { ActionError, Inspector, ResourceState, Status, Title, useAction, useSelection } from "../workbench/controls"
import { KpiStrip } from "../workbench/kpi-strip"
import { EmptyState } from "../workbench/empty-state"
import { PhotoInspector } from "../rayon/photo-inspector"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { DishEditor } from "./dish-editor"
import { LabelWording } from "./source-inspector"
import { labelStates, sections, type Cell, type Evidence, type Matrix, type RevisionDetail, type DeliveryLine, type PhotoRegion } from "./types"

export function cellText(cell: Cell) {
  return [
    cell.contains && "Contient",
    cell.mayContain && "Traces possibles",
    cell.unresolved && "À vérifier",
  ].filter(Boolean).join(" · ") || cell.blankLabel || "Non renseigné"
}

export function CellStatus({ cell, compact = false }: { cell: Cell; compact?: boolean }) {
  const Icon = cell.unresolved ? AlertCircle : cell.contains ? Check : cell.mayContain ? Eye : null
  const state = cell.unresolved ? "unresolved" : cell.contains ? "contains" : cell.mayContain ? "precaution" : "blank"
  const combined = Number(cell.contains) + Number(cell.mayContain) + Number(cell.unresolved) > 1
  return <span className="matrix-state" data-state={state}>
    {Icon && <Icon size={15} aria-hidden />}
    <span className={compact && Icon && !combined ? "sr-only" : undefined}>{cellText(cell)}</span>
  </span>
}

export function MenuMatrix({ wid, eid }: { wid: string; eid: string }) {
  const session = useWorkspaceSession()
  const base = `${workspaceApi(wid)}/allergen`
  const path = `${base}/establishments/${eid}/matrix`
  const selection = useSelection()
  const asOf = selection.get("asOf")
  const category = selection.get("categorie")
  const cursor = selection.get("curseur")
  const audience = selection.get("vue") === "salle" ? "salle" : "interne"
  const resource = useApiResource<Matrix>(`${path}${queryString({ asOf, category, cursor })}`)
  const compare = !!asOf && selection.get("comparer") === "actuel"
  const current = useApiResource<Matrix>(compare ? `${path}${queryString({ category })}` : undefined)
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
      {audience === "interne" && <button type="button" disabled={!data || action.pending} onClick={() => void action.run(() =>
        downloadApiFile(`${path}/export.csv${queryString({ asOf: asOf ?? data?.asOf, category, locale: "fr" })}`, "matrice-allergenes.csv")
      )}>Exporter CSV</button>}
      {audience === "interne" && !asOf && session?.capabilities.manage && !!rows.length && <button className="primary" type="button" onClick={() => selection.set({ modifier: "nouveau", plat: null, allergene: null })}>Ajouter un plat</button>}
    </div>
    <form className="toolbar" key={`${asOf}:${category}:${audience}`} onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const date = audience === "interne" ? String(form.get("snapshot") ?? "") : ""
      selection.set({ ...(audience === "interne" ? { asOf: date ? new Date(`${date}Z`).toISOString() : null } : {}), categorie: String(form.get("category") ?? "").trim(), curseur: null, plat: null, allergene: null, modifier: null })
    }}>
      {audience === "interne" && <label>Date du relevé (UTC) <input name="snapshot" type="datetime-local" defaultValue={asOf?.slice(0, 16)} /></label>}
      <label>Catégorie <input name="category" placeholder="Ex. : Dessert" defaultValue={category} maxLength={120} /></label>
      <button>Afficher le relevé</button>
      {asOf && <button type="button" onClick={() => selection.set({ asOf: null, curseur: null, plat: null, allergene: null, comparer: null })}>Revenir au menu actuel</button>}
      {asOf && audience === "interne" && <button type="button" aria-pressed={compare} onClick={() => selection.set({ comparer: compare ? null : "actuel" })}>Comparer au menu actuel</button>}
    </form>
    <ResourceState resource={resource} /><ActionError error={action.error} />
    {data && <>
      {audience === "interne" ? <KpiStrip label="Indicateurs du relevé affiché" metrics={[
        { label: "Plats sur cette page", value: rows.length },
        { label: "Allergènes suivis", value: data.categories.length },
        { label: "Plats à revoir", value: rows.filter(dish => dish.status === "REVIEW_REQUIRED").length },
      ]} /> : <KpiStrip label="Carte allergènes" metrics={[
        { label: "Plats affichés", value: rows.length },
        { label: "Allergènes suivis", value: data.categories.length },
      ]} />}
      <p className="matrix-date">{audience === "salle"
        ? `Carte mise à jour le ${formatDate(data.asOf, data.establishment.timeZone)}`
        : `Relevé du ${formatDate(data.asOf, data.establishment.timeZone, true)} · ${data.establishment.timeZone}`}</p>
      {compare && audience === "interne" && <>
        <ResourceState resource={current} />
        {current.data && <HistoricalComparison historical={data} current={current.data} />}
      </>}
      {!!rows.length && <ul className="matrix-legend" aria-label="Légende des états">
        <li><Check size={15} aria-hidden /> Contient</li><li><Eye size={15} aria-hidden /> Traces possibles</li>
        {audience === "interne" && <li><AlertCircle size={15} aria-hidden /> À vérifier</li>}
        <li>{audience === "salle" ? "Absence d’allergène déclaré" : "Aucune déclaration relevée"}</li>
      </ul>}
      <div className={`split-work ${audience === "interne" && selectedDish && selectedCell ? "has-inspector" : ""}`}>
        <div className="work-content">
          {!!rows.length && <div className="table-scroll menu-scroll">
            <table className="menu-table" data-audience={audience}>
              <caption className="sr-only">Allergènes déclarés par plat</caption>
              <thead><tr><th scope="col" className="dish-column">Plat</th>{data.categories.map(value => <th key={value} scope="col" data-category={value}>{EU_ALLERGEN_LABELS_FR[value]}</th>)}</tr></thead>
              <tbody>{rows.map((dish, row) => <tr key={dish.dishId}>
                <th scope="row" className="dish-column"><strong>{dish.dishName}</strong>
                  <small>{audience === "salle" ? dish.dishCategory : `${dish.dishCategory} · r${dish.dishRevisionNumber}${dish.evidenceSources?.includes("REPLAY") ? " · Rejeu" : ""}`}</small>
                  {audience === "interne" && <><Status tone={dish.status === "REVIEW_REQUIRED" ? "warning" : "ok"}>{labelStates[dish.status] ?? dish.status}</Status>
                    {!asOf && session?.capabilities.sign && <button type="button" className="edit-dish" aria-label={`Modifier ${dish.dishName}`} onClick={() => selection.set({ modifier: dish.dishId, plat: null, allergene: null })}>Modifier</button>}</>}
                </th>
                {dish.cells.map((cell, col) => <td key={cell.category}>
                  {audience === "salle" ? <CellStatus cell={cell} /> : <button type="button" className="matrix-cell"
                    tabIndex={(Math.min(position.row, rows.length - 1) === row && position.col === col) ? 0 : -1}
                    ref={node => { if (node) buttons.current.set(`${row}:${col}`, node); else buttons.current.delete(`${row}:${col}`) }}
                    aria-label={`${dish.dishName} · ${EU_ALLERGEN_LABELS_FR[cell.category]} · ${cellText(cell)}`}
                    aria-pressed={selectedDish?.dishId === dish.dishId && selectedCell?.category === cell.category}
                    onFocus={event => {
                      setPosition({ row, col })
                      event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })
                    }} onKeyDown={event => navigate(event, row, col)}
                    onClick={() => selection.set({ plat: dish.dishId, allergene: cell.category, modifier: null })}><CellStatus cell={cell} compact /></button>}
                </td>)}
              </tr>)}</tbody>
            </table>
          </div>}
          {!rows.length && <EmptyState action={audience === "interne" && !asOf && session?.capabilities.manage
            ? <button className="primary" type="button" onClick={() => selection.set({ modifier: "nouveau" })}>Ajouter un plat</button> : undefined}
            href="/espaces">Aucune recette publiée sur cette page du relevé.</EmptyState>}
          <div className="toolbar">
            {cursor && <button type="button" onClick={() => selection.set({ curseur: null, plat: null, allergene: null })}>Première page</button>}
            {data.nextCursor && <button type="button" onClick={() => selection.set({ curseur: data.nextCursor, asOf: asOf ?? data.asOf, plat: null, allergene: null })}>Page suivante</button>}
          </div>
        </div>
        {audience === "interne" && selectedDish && selectedCell && <Inspector revealKey={selectedDish.dishRevisionId + selectedCell.category} title={`${selectedDish.dishName} · ${EU_ALLERGEN_LABELS_FR[selectedCell.category]}`}
            close={() => selection.set({ plat: null, allergene: null })}>
            <CellEvidence key={`${selectedDish.dishRevisionId}:${selectedCell.category}`} cell={selectedCell} revisionId={selectedDish.dishRevisionId} base={base} wid={wid} eid={eid} />
          </Inspector>}
      </div>
      {audience === "interne" && !asOf && (editingDish ? session?.capabilities.sign : edit === "nouveau" && session?.capabilities.manage) && <Inspector drawer title={editingDish ? `Modifier ${editingDish.dishName}` : "Ajouter un plat"}
        close={() => selection.set({ modifier: null })}>
        <DishEditor key={edit} dish={editingDish} base={base} eid={eid} saved={() => { selection.set({ modifier: null }); resource.refresh() }} />
      </Inspector>}
    </>}
  </>
}

type EvidenceResult = {
  dishRevision: { establishmentId: string }
  items: {
    revision: RevisionDetail
    scanId: string
    source: string
    deliveryLine: DeliveryLine
    evidence: (Evidence & { photo: { assetId: string; sha256?: string; region: PhotoRegion | null } | null })[]
  }[]
}

function HistoricalComparison({ historical, current }: { historical: Matrix; current: Matrix }) {
  const currentDishes = new Map(current.items.map(dish => [dish.dishId, dish]))
  const changes = historical.items.flatMap(previous => {
    const next = currentDishes.get(previous.dishId)
    if (!next) return []
    const cells = previous.cells.flatMap(before => {
      const after = next.cells.find(cell => cell.category === before.category)
      return after && cellText(before) !== cellText(after) ? [{ before, after }] : []
    })
    return previous.dishRevisionId !== next.dishRevisionId || cells.length ? [{ previous, next, cells }] : []
  })
  return <section className="historical-comparison">
    <h2>Comparaison avec le relevé actuel</h2>
    <p>Plats communs aux deux pages · {formatDate(current.asOf, current.establishment.timeZone, true)}</p>
    {changes.length ? <ul>{changes.map(({ previous, next, cells }) => <li key={next.dishId}>
      <strong>{next.dishName}</strong> · r{previous.dishRevisionNumber} → r{next.dishRevisionNumber}
      {cells.map(({ before, after }) => <p key={before.category}>{EU_ALLERGEN_LABELS_FR[before.category]} · {cellText(before)} → {cellText(after)}</p>)}
    </li>)}</ul> : <p>Aucune différence pour les plats communs aux deux pages.</p>}
  </section>
}

function CellEvidence({ cell, revisionId, base, eid, wid }: {
  cell: Cell; revisionId: string; base: string; eid: string; wid: string
}) {
  const resource = useApiResource<EvidenceResult>(cell.evidenceIds.length ?
    `${base}/dish-revisions/${revisionId}/evidence${queryString({ category: cell.category })}` : undefined)
  const matches = resource.data?.dishRevision.establishmentId === eid ? resource.data.items : []
  return <div className="evidence-stack">
    <CellStatus cell={cell} />
    {!!cell.specificSubstances.length && <p>{cell.specificSubstances.join(", ")}</p>}
    <ResourceState resource={resource} />
    {matches.map(({ revision, scanId, deliveryLine, evidence, source }) => <section key={revision.id} className="evidence-stack">
      <p>{deliveryLine.delivery.supplier.name} · {deliveryLine.supplierProduct.name} · Lot {deliveryLine.lotCode}</p>
      <p>Révision {revision.number} · Livraison {deliveryLine.delivery.deliveryRef}
        {revision.signer && ` · ${formatOperatorName(revision.signer.displayName)}`}
        {revision.signedAt && ` · ${formatDate(revision.signedAt, deliveryLine.delivery.establishment.timeZone, true)}`}
        {(source === "REPLAY" || source === "LIVE") && ` · ${sourceLabelsFr[source]}`}</p>
      {evidence.map(item => <div key={item.id}>
        <h3>{sections[item.section as keyof typeof sections]}</h3>
        <blockquote><mark>{item.originalQuote}</mark></blockquote>
        {item.photo && <details className="work-details"><Summary>Photographie source</Summary>
          <PhotoInspector src={`${workspaceApi(wid)}/assets/${encodeURIComponent(item.photo.assetId)}/view`}
            alt={`Étiquette du lot ${deliveryLine.lotCode}`} allowLightbox
            selected={item.photo.region ? { id: item.id, ordinal: 0, rawText: item.originalQuote, box: item.photo.region } : undefined} />
          {item.photo.sha256 && <p>SHA-256 <code>{item.photo.sha256}</code></p>}
        </details>}
      </div>)}
      <LabelWording text={revision.correctedSections} evidence={evidence} />
      <Link href={`/allergenscan/w/${wid}/establishments/${eid}/labels/${scanId}`}>Ouvrir la fiche source</Link>
    </section>)}
  </div>
}
