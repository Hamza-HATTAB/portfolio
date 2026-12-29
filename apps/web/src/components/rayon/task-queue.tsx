"use client"

import Link from "next/link"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, downloadApiFile, downloadFile, formatCents, formatDate, jsonRequest, workspaceApi } from "@/lib/api"
import { ActionError, Inspector, ResourceState, Status, Title, useAction, useSelection } from "../workbench/controls"
import { KpiStrip } from "../workbench/kpi-strip"
import { useWorkspaceSession } from "../workbench/workspace-session"
import { actions, outcomes, type Store, type Task } from "./types"

const columns = ["storeCode", "bayCode", "auditId", "taskId", "ean13", "kind", "status", "assignee", "expectedCents", "observedCents", "createdAt", "resolvedAt", "source"] as const
type ExportRow = Record<typeof columns[number], string | number | null>

function spreadsheetCell(value: string | number | null) {
  if (value == null) return ""
  if (typeof value === "number") return String(value)
  const safe = /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}

export function TaskQueue({ wid, storeId }: { wid: string; storeId?: string }) {
  const base = `/rayonpulse/w/${wid}`
  const path = `${workspaceApi(wid)}/rayon/tasks`
  const resource = useApiResource<Task[]>(path)
  const stores = useApiResource<Store[]>(`${workspaceApi(wid)}/rayon/stores`)
  const selection = useSelection()
  const exportAction = useAction()
  const state = selection.get("etat")
  const selectedStore = storeId ?? selection.get("magasin")
  const tasks = resource.data?.filter(item => (!state || item.status === state) && (!selectedStore || item.storeId === selectedStore))
  const selected = tasks?.find(item => item.id === selection.get("tache"))
  const exportTasks = (format: "csv" | "json") => exportAction.run(async () => {
    const filename = `rayon-tasks.${format}`
    if (!selectedStore && !state) return downloadApiFile(`${path}/export?format=${format}`, filename)
    const ids = new Set(tasks?.map(task => task.id))
    const rows = (await apiRequest<ExportRow[]>(`${path}/export?format=json`)).filter(row => typeof row.taskId === "string" && ids.has(row.taskId))
    const content = format === "json" ? JSON.stringify(rows, null, 2) : [
      columns.join(","), ...rows.map(row => columns.map(column => spreadsheetCell(row[column])).join(",")),
    ].join("\r\n")
    downloadFile(new Blob([content], { type: format === "csv" ? "text/csv;charset=utf-8" : "application/json" }), filename)
  })
  return <>
    <Title eyebrow={stores.data?.find(item => item.id === selectedStore)?.name}>File de tâches</Title>
    {tasks && <KpiStrip label="Tâches de la vue" metrics={[
      { label: "À attribuer", value: tasks.filter(task => task.status === "OPEN").length },
      { label: "Attribuées", value: tasks.filter(task => task.status === "ASSIGNED").length },
      { label: "Résolues", value: tasks.filter(task => task.status === "DONE").length },
    ]} />}
    <div className="toolbar task-filters">
      {!storeId && <label>Magasin <select value={selectedStore ?? ""} onChange={event => selection.set({ magasin: event.target.value, tache: null })}>
        <option value="">Tous les magasins</option>{stores.data?.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
      </select></label>}
      <label>État <select value={state ?? ""} onChange={event => selection.set({ etat: event.target.value, tache: null })}>
        <option value="">Tous les états</option>{["OPEN", "ASSIGNED", "DONE", "DISMISSED"].map(value => <option key={value} value={value}>{outcomes[value]}</option>)}
      </select></label>
      <div className="toolbar task-exports">
        <button type="button" disabled={exportAction.pending || !tasks} onClick={() => void exportTasks("csv")}>Exporter CSV</button>
        <button type="button" disabled={exportAction.pending || !tasks} onClick={() => void exportTasks("json")}>Exporter JSON</button>
      </div>
    </div>
    <ActionError error={exportAction.error} /><ResourceState resource={resource} />
    <div className={`split-work ${selected ? "has-inspector" : ""}`}>
      <div className="work-content">
        {!!tasks?.length && <div className="table-scroll"><table><thead><tr><th scope="col">Action</th><th scope="col">Baie</th><th scope="col">Attribuée à</th><th scope="col">État</th></tr></thead>
          <tbody>{tasks.map(task => <tr key={task.id}><th scope="row">
            <button type="button" aria-pressed={selected?.id === task.id} onClick={() => selection.set({ tache: task.id })}>{actions[task.kind] ?? task.kind}</button>
            <small>{task.detectedLabel}</small></th><td>{task.store?.code} / {task.bay?.code}</td><td>{task.assignee?.displayName ?? "À attribuer"}</td>
            <td><Status tone={task.status === "DONE" ? "ok" : "pending"}>{outcomes[task.status] ?? task.status}</Status></td></tr>)}</tbody>
        </table></div>}
        {tasks?.length === 0 && <p>Aucune tâche pour ces filtres.</p>}
      </div>
      {selected && <Inspector title={actions[selected.kind] ?? selected.kind} close={() => selection.set({ tache: null })}>
        <Link href={`${base}/audits/${selected.shelfAuditId}`}>Voir l’audit source</Link>
        <p>{selected.detectedLabel} · {selected.ean13}</p>
        <p>Attendu {formatCents(selected.expectedPriceCents)} · Observé {formatCents(selected.shelfPriceCents)}</p>
        <p>Créée le {formatDate(selected.createdAt, stores.data?.find(item => item.id === selected.storeId)?.timeZone, true)}</p>
        {selected.resolution && <p>{selected.resolution}</p>}
        <TaskEditor key={`${selected.id}:${selected.status}`} task={selected} path={path} saved={resource.refresh} />
      </Inspector>}
    </div>
  </>
}

function TaskEditor({ task, path, saved }: { task: Task; path: string; saved: () => void }) {
  const session = useWorkspaceSession()
  const action = useAction()
  const manage = session?.capabilities.manage
  const members = useApiResource<{ id: string; displayName: string }[]>(manage && task.status === "OPEN" ? `${path}/assignees` : undefined)
  if (!session?.capabilities.operate || task.status === "DONE" || task.status === "DISMISSED") return null

  function claim(assigneeId: string) {
    return apiRequest(`${path}/${task.id}`, jsonRequest("PATCH", { status: "ASSIGNED", assigneeId })).then(saved)
  }

  if (task.status === "OPEN") return <div className="work-form">
    <button type="button" className="primary" disabled={action.pending} onClick={() => void action.run(() => claim(session.userId))}>Me l’attribuer</button>
    {manage && <form className="work-form" onSubmit={action.submit(form => claim(String(form.get("assignee"))))}>
      <label>Membre éligible <select name="assignee" required defaultValue="">
        <option value="">Sélectionner un membre</option>
        {members.data?.map(member => <option key={member.id} value={member.id}>{member.displayName}</option>)}
      </select></label>
      <button disabled={action.pending}>Attribuer</button>
      <ResourceState resource={members} />
    </form>}
    <ActionError error={action.error} />
  </div>

  if (!manage && task.assigneeId !== session.userId) return null
  return <form className="work-form" onSubmit={action.submit(async form => {
    const status = String(form.get("status"))
    const resolution = String(form.get("resolution"))
    await apiRequest(`${path}/${task.id}`, jsonRequest("PATCH", { status, resolution }))
    saved()
  })}>
    <label>Nouvel état <select name="status" defaultValue="DONE">
      <option value="DONE">Terminée</option><option value="DISMISSED">Écartée</option>
    </select></label>
    <label>Résolution <textarea name="resolution" required maxLength={1000} /></label>
    <button className="primary" disabled={action.pending}>Mettre à jour la tâche</button>
    <ActionError error={action.error} />
    <button type="button" disabled={action.pending} onClick={() => void action.run(async () => {
      await apiRequest(`${path}/${task.id}`, jsonRequest("PATCH", { status: "OPEN" }))
      saved()
    })}>Libérer la tâche</button>
  </form>
}
