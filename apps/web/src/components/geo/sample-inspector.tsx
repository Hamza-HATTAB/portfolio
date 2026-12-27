"use client"

import { ExternalLink } from "lucide-react"
import { formatDate, safeHttpUrl } from "@/lib/api"
import { MarkedText, Status } from "../workbench/controls"
import { sampleLabels, type Citation, type Sample } from "./types"

export function SampleInspector({ sample, brandId, citationId, selectCitation, openPatch }: {
  sample: Sample; brandId: string; citationId?: string; selectCitation: (id: string) => void; openPatch?: (url: string) => (() => void) | undefined
}) {
  const citations: Citation[] = sample.citations.length ? sample.citations : sample.citedUrls.map((url, index) => ({ id: String(index), url }))
  const match = sample.brandMatches.find(item => item.brandId === brandId)
  const selected = citations.find(item => item.id === citationId) ?? citations.find(item =>
    item.answerStart != null && item.answerEnd != null && match?.answerStart != null && match.answerEnd != null
    && item.answerStart < match.answerEnd && item.answerEnd > match.answerStart)
  const patch = selected && openPatch?.(selected.url)
  return <div className="evidence-stack">
    <Status tone={sample.status === "OK" ? "ok" : "warning"}>{sampleLabels[sample.status] ?? sample.status}</Status>
    <h3>{sample.promptText ?? sample.promptFr}</h3>
    <p className="sampled">{sample.model} · {formatDate(sample.sampledAt, "Europe/Paris", true)}</p>
    {sample.errorCode && <p className="sampled">{sample.errorCode}</p>}
    {sample.answerText ? <blockquote className="answer-text"><MarkedText text={sample.answerText} ranges={[
      ...(match?.mentioned ? [{ start: match.answerStart, end: match.answerEnd }] : []),
      ...(selected ? [{ start: selected.answerStart, end: selected.answerEnd }] : []),
    ]} /></blockquote> : <p>Aucun texte de réponse enregistré.</p>}
    {match && <p>{match.mentioned ? `Mention relevée · ${match.matchedAlias ?? ""}` : "Marque non mentionnée dans cette réponse"}</p>}
    <h3>Citations</h3>
    {citations.length ? <ul className="citation-list">{citations.map((citation, index) => {
      const link = safeHttpUrl(citation.url)
      const redirect = link && new URL(link).hostname.endsWith("vertexaisearch.cloud.google.com")
      return <li key={citation.id}>
        <button type="button" aria-pressed={selected?.id === citation.id} onClick={() => selectCitation(citation.id)}>
          Passage {index + 1}{citation.answerStart == null ? " · sans repère" : ""}
        </button>
        {link ? <a href={link} target="_blank" rel="noreferrer">{citation.title || (redirect ? "Redirection du fournisseur" : new URL(link).hostname)} <ExternalLink size={14} aria-hidden /></a> : <span>{citation.title || citation.url}</span>}
      </li>
    })}</ul> : <p>Aucune citation enregistrée.</p>}
    {patch && <button type="button" className="primary" onClick={patch}>Comparer le correctif à la source</button>}
  </div>
}
