"use client"

import { useEffect, useRef } from "react"
import { formatErrorCode } from "@/lib/presentation-fr"
import { formatDate, safeHttpUrl } from "@/lib/api"
import { MarkedText, Status } from "../workbench/controls"
import { sampleLabels, type Citation, type Sample } from "./types"

function citationHost(url: string) {
  const link = safeHttpUrl(url)
  if (!link) return ""
  const host = new URL(link).hostname
  return host.endsWith("vertexaisearch.cloud.google.com") ? "Redirection du fournisseur" : host
}

export function SampleInspector({ sample, brandId, citationId, selectCitation, openPatch }: {
  sample: Sample; brandId: string; citationId?: string; selectCitation: (id: string) => void; openPatch?: (url: string) => (() => void) | undefined
}) {
  const citations: Citation[] = sample.citations.length ? sample.citations : sample.citedUrls.map((url, index) => ({ id: String(index), url }))
  const match = sample.brandMatches.find(item => item.brandId === brandId)
  const explicit = citations.find(item => item.id === citationId)
  const matchedCitation = explicit ?? citations.find(item =>
    item.answerStart != null && item.answerEnd != null && match?.answerStart != null && match.answerEnd != null
    && item.answerStart < match.answerEnd && item.answerEnd > match.answerStart)
  const activeCitation = explicit ?? (citationId === undefined ? matchedCitation : undefined)
  const patch = activeCitation && openPatch?.(activeCitation.url)
  const excerptRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!citationId || !excerptRef.current) return
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
    excerptRef.current.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced ? "auto" : "smooth" })
  }, [citationId])

  const activeLink = activeCitation ? safeHttpUrl(activeCitation.url) : undefined
  const activeHost = activeCitation ? citationHost(activeCitation.url) : ""
  const hasOffsets = activeCitation?.answerStart != null && activeCitation?.answerEnd != null
    && activeCitation.answerStart >= 0 && activeCitation.answerEnd > activeCitation.answerStart
    && !!sample.answerText && activeCitation.answerEnd <= sample.answerText.length
  const excerpt = hasOffsets && sample.answerText ? sample.answerText.slice(activeCitation!.answerStart!, activeCitation!.answerEnd!) : null

  return <div className="evidence-stack sample-evidence">
    <Status tone={sample.status === "OK" ? "ok" : "warning"}>{sampleLabels[sample.status] ?? sample.status}</Status>
    <h3>{sample.promptText ?? sample.promptFr}</h3>
    <p className="sampled">{sample.model} · {formatDate(sample.sampledAt, "Europe/Paris", true)}</p>
    {sample.errorCode && <p className="sampled">{formatErrorCode(sample.errorCode)}</p>}
    {sample.answerText ? <blockquote className="answer-text"><MarkedText text={sample.answerText} ranges={[
      ...(match?.mentioned ? [{ start: match.answerStart, end: match.answerEnd }] : []),
      ...(activeCitation ? [{ start: activeCitation.answerStart, end: activeCitation.answerEnd }] : []),
    ]} /></blockquote> : <p>Aucun texte de réponse enregistré.</p>}
    {match && <p>{match.mentioned ? `Mention relevée · ${match.matchedAlias ?? ""}` : "Marque non mentionnée dans cette réponse"}</p>}
    <h3>Citations</h3>
    {citations.length ? <ul className="citation-list">{citations.map((citation, index) => {
      const link = safeHttpUrl(citation.url)
      const host = citationHost(citation.url)
      return <li key={citation.id} data-selected={activeCitation?.id === citation.id}>
        <button type="button" aria-pressed={activeCitation?.id === citation.id} onClick={() => selectCitation(citation.id)}>
          Passage {index + 1}{citation.answerStart == null ? " · sans repère" : ""}
        </button>
        {link ? <a href={link} target="_blank" rel="noreferrer">{citation.title || host}</a> : <span>{citation.title || citation.url}</span>}
      </li>
    })}</ul> : <p>Aucune citation enregistrée.</p>}
    {activeCitation && <section ref={excerptRef} className="citation-excerpt" aria-label="Extrait de la citation sélectionnée">
      <div className="citation-excerpt-head">
        <strong>{activeCitation.title || activeHost || "Source sélectionnée"}</strong>
        {activeHost && <span className="sampled">{activeHost}</span>}
      </div>
      {excerpt ? <blockquote>{excerpt}</blockquote> : <p className="sampled">Passage non localisé dans le texte de réponse.</p>}
      <div className="toolbar">
        {activeLink && <a href={activeLink} target="_blank" rel="noreferrer">Ouvrir la source</a>}
        {patch && <button type="button" className="primary" onClick={patch}>Comparer le correctif à la source</button>}
      </div>
    </section>}
  </div>
}
