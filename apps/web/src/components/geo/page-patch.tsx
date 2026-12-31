"use client"

import { useState } from "react"
import { Summary } from "@/components/workbench/form-controls"
import { useApiResource } from "@/hooks/use-api-resource"
import { downloadFile, safeHttpUrl } from "@/lib/api"
import { ResourceState, Status } from "../workbench/controls"
import type { Page, Patch } from "./types"

const statuses: Record<string, string> = { VALID: "Patch validé", NO_CHANGE: "Aucun changement nécessaire", NEEDS_REVIEW: "À vérifier", FAILED: "Audit en échec" }
const opLabels: Record<string, string> = { add: "Ajouter", replace: "Remplacer", remove: "Supprimer" }

function serializePatch(operations: NonNullable<Patch["operations"]>) {
  return JSON.stringify(operations.map(({ op, path, value }) => ({ op, path, value })), null, 2)
}

function previousValue(document: unknown, path: string) {
  let current = document
  for (const segment of path.split("/").slice(1)) {
    const key = segment.replaceAll("~1", "/").replaceAll("~0", "~")
    if (!current || typeof current !== "object" || !Object.hasOwn(current, key)) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

function DiffCode({ value, kind }: { value: unknown; kind: "before" | "after" }) {
  const lines = (JSON.stringify(value, null, 2) ?? "—").split("\n")
  return <pre className={`patch-${kind} diff-code`}>
    {lines.map((line, index) => <span className="diff-line" key={index}><span className="diff-line-number" aria-hidden>{index + 1}</span>
      <code>{kind === "before" ? "−" : "+"} {line}</code>
    </span>)}
  </pre>
}

const htmlTags: Record<string, [string, string]> = {
  h1: ["<h1>", "</h1>"], title: ["<title>", "</title>"],
  metaDescription: ['<meta name="description" content="', '">'],
}

export function PagePatch({ endpoint, page, operation, select }: { endpoint: string; page: Page; operation?: string; select: (id: string) => void }) {
  const resource = useApiResource<Patch>(endpoint)
  const [copyFeedback, setCopyFeedback] = useState("")
  const patch = resource.data
  const selected = patch?.operations?.[Number(operation ?? 0)]
  const facts = [
    ["url", "Adresse de la page", page.facts?.url ?? page.finalUrl ?? page.requestedUrl],
    ["h1", "Titre visible", page.facts?.h1],
    ["title", "Titre de la page", page.facts?.title],
    ["metaDescription", "Description relevée", page.facts?.metaDescription],
  ]
  const url = safeHttpUrl(page.finalUrl ?? page.requestedUrl)
  return <div className="evidence-stack patch-evidence">
    {url && <a href={url} target="_blank" rel="noreferrer">{url}</a>}
    <ResourceState resource={resource} />
    <div className="patch-comparison"><section className="evidence-stack">
    {patch && <>
      <Status tone={patch.status === "VALID" || patch.status === "NO_CHANGE" ? "ok" : "warning"}>{statuses[patch.status] ?? patch.status}</Status>
      {patch.errors?.map(error => <p key={error}>{error}</p>)}
      {patch.status === "VALID" && patch.exportable && patch.operations && <>
        <h3>Opérations proposées</h3>
        <ol className="patch-list">{patch.operations.map((item, index) => {
          const old = previousValue(page.existingJsonLd, item.path)
          return <li key={index}>
            <button type="button" className="patch-op-chip" aria-pressed={selected === item} onClick={() => select(String(index))}>
              <span className="patch-op-label">{opLabels[item.op] ?? item.op}</span>
              <code>{item.path}</code>
            </button>
            {(item.op === "replace" || item.op === "remove") && old !== undefined && <DiffCode kind="before" value={old} />}
            {item.op !== "remove" && <DiffCode kind="after" value={item.value} />}
          </li>
        })}</ol>
        <div className="toolbar">
          <button type="button" onClick={() => {
            downloadFile(new Blob([serializePatch(patch.operations ?? [])], { type: "application/json" }), "patch-jsonld.json")
          }}>Exporter le patch JSON</button>
          <button type="button" onClick={async () => {
            try {
              if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable")
              await navigator.clipboard.writeText(serializePatch(patch.operations ?? []))
              setCopyFeedback("Patch JSON-LD copié.")
            } catch {
              setCopyFeedback("Copie impossible dans ce navigateur.")
            }
          }}>Copier le patch JSON-LD</button>
        </div>
        {copyFeedback && <p className="sampled" role="status" aria-live="polite">{copyFeedback}</p>}
      </>}
    </>}
    </section><section className="evidence-stack"><h3>Extraits de la page enregistrée</h3>
    <dl className="source-excerpts">{facts.map(([source, title, text]) => {
      if (!text) return null
      const grounded = selected?.evidenceIds?.some(id => {
        const evidence = patch?.evidenceMap?.[id]
        return evidence?.source === source && evidence?.value === text
      })
      const tags = htmlTags[source ?? ""]
      return <div key={source}><dt>{title}</dt><dd><code>{tags?.[0]}{grounded ? <mark>{text}</mark> : text}{tags?.[1]}</code></dd></div>
    })}</dl></section></div>
    <details className="work-details"><Summary>JSON-LD existant</Summary><pre>{JSON.stringify(page.existingJsonLd, null, 2)}</pre></details>
  </div>
}
