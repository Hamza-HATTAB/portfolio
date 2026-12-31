"use client"

import { Summary } from "@/components/workbench/form-controls"
import Link from "next/link"
import { useApiResource } from "@/hooks/use-api-resource"
import { formatOperatorName } from "@/lib/presentation-fr"
import { formatDate } from "@/lib/api"
import { ResourceState } from "../workbench/controls"
import { labelStates, type Affected, type Revision, type RevisionDetail } from "./types"

export function RevisionTimeline({ revision, scanPath, base, timeZone, menu }: { revision: Revision; scanPath: string; base: string; timeZone: string; menu: string }) {
  const path = `${base}/label-revisions`
  const affected = useApiResource<Affected>(`${path}/${revision.id}/affected-dishes`)
  const timeline = useApiResource<RevisionDetail[]>(`${scanPath}/revisions?version=${encodeURIComponent(revision.id)}-${revision.version}`)
  return <section className="ruled-section revision-history">
    <h2>Révisions et plats affectés</h2>
    <ResourceState resource={timeline} />
    <ol className="revision-timeline">
      {timeline.data?.map(item => <li key={item.id}>
        <details className="work-details">
          <Summary>Révision {item.number} · {labelStates[item.status] ?? item.status}</Summary>
          <p>{formatDate(item.signedAt ?? item.createdAt, timeZone, true)}{item.signer && ` · ${formatOperatorName(item.signer.displayName)}`}</p>
          {item.reason && <p>{item.reason}</p>}
          {item.evidence.map(evidence => <blockquote key={evidence.id}><mark>{evidence.originalQuote}</mark></blockquote>)}
        </details>
      </li>)}
    </ol>
    <ResourceState resource={affected} />
    {affected.data?.affectedDishRevisions.map(item => <p key={item.id}>
      <Link href={menu}>{item.dish.name}</Link> · recette r{item.number} · {labelStates[item.status] ?? item.status}
      {item.ingredients.length > 0 && ` · ${item.ingredients.map(ingredient => ingredient.ingredientName).join(", ")}`}
    </p>)}
    {affected.data?.affectedDishRevisions.length === 0 && <p>Aucune recette liée à cette étiquette.</p>}
  </section>
}
