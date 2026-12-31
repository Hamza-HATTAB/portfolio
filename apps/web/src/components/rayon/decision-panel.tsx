"use client"

import { Select } from "@/components/workbench/form-controls"
import { useRef, useState } from "react"
import { formatFindingReason, formatSignedCents } from "@/lib/presentation-fr"
import { apiRequest, formatCents, jsonRequest } from "@/lib/api"
import { ActionError, Status, useAction } from "../workbench/controls"
import { actions, findingAction, findingLabels, outcomes, type Audit, type Finding, type Observation } from "./types"

type Decision = { findingId: string; outcome: "CONFIRMED" | "DISMISSED"; action?: string; reason?: string }

export function FindingEvidence({ audit, finding, observation }: { audit: Audit; finding?: Finding; observation?: Observation }) {
  const sku = audit.comparisonSnapshot?.catalog.find(item => item.id === finding?.skuId)
  const observed = finding?.actualCents ?? observation?.shelfCents
  const expected = finding?.expectedCents
  const delta = observed != null && expected != null ? observed - expected : null
  return <div className="evidence-stack">
    {observation && <><h3>{observation.rawText}</h3><p>{[observation.packText, observation.ean13].filter(Boolean).join(" · ")}</p></>}
    {finding && <>
      <h3>{findingLabels[finding.issue] ?? "Écart à examiner"}</h3>
      <dl className="price-pair">
        <div><dt>Étiquette observée</dt><dd>{formatCents(observed)}</dd></div>
        <div><dt>Prix attendu lors de la capture</dt><dd>{formatCents(expected)}</dd></div>
        {delta !== null && <div className="price-delta" data-direction={delta > 0 ? "higher" : delta < 0 ? "lower" : "equal"}>
          <dt>Écart</dt><dd>{formatSignedCents(delta)}</dd>
        </div>}
      </dl>
      <p>{formatFindingReason(finding.reason)}</p>
      {finding.decision && <p><Status tone="ok">{outcomes[finding.decision] ?? finding.decision}</Status> {finding.decisionReason}</p>}
    </>}
    {observation?.promoText && <p>Condition lue · {observation.promoText}</p>}
    {sku && <div className="price-rule"><h3>Règle tarifaire à la capture</h3>
      <p>{sku.productName} · {sku.packSizeLabel ?? [sku.packQuantity, sku.packUnit].filter(Boolean).join(" ")}</p>
      <p>Prix de base magasin · {formatCents(sku.expectedPriceCents)}</p>
      {sku.promotions?.map((promo, index) => <p key={index}>{promo.kind === "LOYALTY" ? "Prix fidélité" : "Promotion sans condition"} · {formatCents(promo.priceCents)}{promo.conditionText && ` · ${promo.conditionText}`}</p>)}
    </div>}
  </div>
}

export function DecisionPanel({ audit, endpoint, etag, selected, select, refreshed }: {
  audit: Audit; endpoint: string; etag?: string; selected?: Finding; select: (item: Finding) => void; refreshed: () => void
}) {
  const unresolved = audit.findings?.filter(item => !item.decision && item.issue !== "OK") ?? []
  const [decisions, setDecisions] = useState<Record<string, Decision>>({})
  const [validationError, setValidationError] = useState("")
  const outcomeRef = useRef<HTMLSelectElement>(null)
  const action = useAction()
  const key = useRef<{ request: string; id: string } | null>(null)
  const complete = unresolved.length > 0 && unresolved.every(item => decisions[item.id])
  const editable = selected && unresolved.some(item => item.id === selected.id)
  if (audit.reviewStatus !== "REVIEW_REQUIRED" || !unresolved.length) return null
  return <section className="decision-panel">
    <h2>Décisions de revue</h2>
    <p>{unresolved.filter(item => decisions[item.id]).length} / {unresolved.length} écarts traités</p>
    <div className="finding-list">
      {unresolved.map(item => <button key={item.id} type="button" aria-pressed={selected?.id === item.id} onClick={() => { setValidationError(""); select(item) }}>
        {findingLabels[item.issue] ?? "Écart"}{decisions[item.id] ? ` · ${outcomes[decisions[item.id].outcome]}` : ""}
      </button>)}
    </div>
    {editable && <form key={selected.id} className="work-form" noValidate onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const outcome = String(form.get("outcome") ?? "") as Decision["outcome"] | ""
      if (!outcome) {
        setValidationError("Sélectionnez une décision pour cet écart.")
        outcomeRef.current?.focus()
        return
      }
      setValidationError("")
      const reason = String(form.get("reason")).trim()
      const decision: Decision = { findingId: selected.id, outcome, ...(reason && { reason }) }
      if (outcome === "CONFIRMED" && findingAction[selected.issue]) decision.action = findingAction[selected.issue]
      setDecisions(current => ({ ...current, [selected.id]: decision }))
    }}>
      <label>Décision pour cet écart <Select ref={outcomeRef} name="outcome" defaultValue={decisions[selected.id]?.outcome ?? ""} required
        aria-invalid={Boolean(validationError) || undefined} aria-describedby={validationError ? "decision-outcome-error" : undefined}
        onChange={() => setValidationError("")}>
        <option value="" disabled>Choisir une décision</option><option value="CONFIRMED">Confirmer</option><option value="DISMISSED">Écarter</option>
      </Select></label>
      {validationError && <p id="decision-outcome-error" className="validation-error" role="alert">{validationError}</p>}
      {findingAction[selected.issue] && <p>Action si l’écart est confirmé · {actions[findingAction[selected.issue]]}</p>}
      <label>Commentaire <input name="reason" placeholder="Ex. : L’étiquette correspond à une ancienne offre" defaultValue={decisions[selected.id]?.reason} maxLength={1000} /></label>
      <button type="submit" disabled={action.pending}>Enregistrer la décision</button>
    </form>}
    <button type="button" className="primary" disabled={!complete || !etag || action.pending} onClick={() => void action.run(async () => {
      const body = { decisions: unresolved.map(item => decisions[item.id]) }
      const request = JSON.stringify([etag, body])
      if (request !== key.current?.request) key.current = { request, id: crypto.randomUUID() }
      await apiRequest(`${endpoint}/reviews`, jsonRequest("POST", body, {
        "If-Match": etag!, "Idempotency-Key": key.current.id,
      }))
      refreshed()
    })}>Finaliser la revue</button>
    <ActionError error={action.error} />
    {action.error && <button type="button" onClick={refreshed}>Recharger l’audit</button>}
  </section>
}
