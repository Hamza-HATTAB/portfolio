"use client"

import { useApiResource } from "@/hooks/use-api-resource"
import { downloadFile, safeHttpUrl } from "@/lib/api"
import { ResourceState, Status } from "../workbench/controls"
import type { Page, Patch } from "./types"

const statuses: Record<string, string> = { VALID: "Patch validé", NO_CHANGE: "Aucun changement nécessaire", NEEDS_REVIEW: "À vérifier", FAILED: "Audit en échec" }

function previousValue(document: unknown, path: string) {
  let current = document
  for (const segment of path.split("/").slice(1)) {
    const key = segment.replaceAll("~1", "/").replaceAll("~0", "~")
    if (!current || typeof current !== "object" || !Object.hasOwn(current, key)) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

export function PagePatch({ endpoint, page, operation, select }: { endpoint: string; page: Page; operation?: string; select: (id: string) => void }) {
  const resource = useApiResource<Patch>(endpoint)
  const patch = resource.data
  const selected = patch?.operations?.[Number(operation ?? 0)]
  const facts = [
    ["url", "Adresse de la page", page.facts?.url ?? page.finalUrl ?? page.requestedUrl],
    ["h1", "Titre visible", page.facts?.h1],
    ["title", "Titre de la page", page.facts?.title],
    ["metaDescription", "Description relevée", page.facts?.metaDescription],
  ]
  const url = safeHttpUrl(page.finalUrl ?? page.requestedUrl)
  return <div className="evidence-stack">
    {url && <a href={url} target="_blank" rel="noreferrer">{url}</a>}
    <ResourceState resource={resource} />
    {patch && <>
      <Status tone={patch.status === "VALID" || patch.status === "NO_CHANGE" ? "ok" : "warning"}>{statuses[patch.status] ?? patch.status}</Status>
      {patch.errors?.map(error => <p key={error}>{error}</p>)}
      {patch.status === "VALID" && patch.exportable && patch.operations && <>
        <h3>Opérations proposées</h3>
        <ol className="patch-list">{patch.operations.map((item, index) => {
          const old = previousValue(page.existingJsonLd, item.path)
          return <li key={index}>
            <button type="button" aria-pressed={selected === item} onClick={() => select(String(index))}><code>{item.op} {item.path}</code></button>
            {old !== undefined && <pre className="patch-before">− {JSON.stringify(old, null, 2)}</pre>}
            <pre className="patch-after">+ {JSON.stringify(item.value, null, 2)}</pre>
          </li>
        })}</ol>
        <button type="button" onClick={() => {
          const operations = patch.operations?.map(({ op, path, value }) => ({ op, path, value }))
          downloadFile(new Blob([JSON.stringify(operations, null, 2)], { type: "application/json" }), "patch-jsonld.json")
        }}>Exporter le patch JSON</button>
      </>}
    </>}
    <h3>Extraits de la page enregistrée</h3>
    <dl className="source-excerpts">{facts.map(([source, title, text]) => {
      if (!text) return null
      const grounded = selected?.evidenceIds?.some(id => {
        const evidence = patch?.evidenceMap?.[id]
        return evidence?.source === source && evidence?.value === text
      })
      return <div key={source}><dt>{title}</dt><dd>{grounded ? <mark>{text}</mark> : text}</dd></div>
    })}</dl>
    <details><summary>JSON-LD existant</summary><pre>{JSON.stringify(page.existingJsonLd, null, 2)}</pre></details>
  </div>
}
