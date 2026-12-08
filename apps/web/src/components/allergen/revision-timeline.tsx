"use client"

import Link from "next/link"
import { useApiResource } from "@/hooks/use-api-resource"
import { formatDate } from "@/lib/api"
import { ResourceState, Status } from "../workbench/controls"
import { labelStates, type Affected, type Revision } from "./types"

export function RevisionTimeline({ revision, base, timeZone, menu }: { revision: Revision; base: string; timeZone: string; menu: string }) {
  const path = `${base}/label-revisions`
  const affected = useApiResource<Affected>(`${path}/${revision.id}/affected-dishes`)
  const prior = useApiResource<Affected>(revision.supersedesId ? `${path}/${revision.supersedesId}/affected-dishes` : undefined)
  return <section className="ruled-section">
    <h2>Révisions et plats affectés</h2>
    <ol className="revision-timeline">
      <li><strong>Révision {revision.number}</strong> <Status tone={revision.status === "SIGNED" ? "ok" : "pending"}>{labelStates[revision.status] ?? revision.status}</Status>
        <p>{formatDate(revision.signedAt ?? revision.createdAt, timeZone, true)}</p>{revision.reason && <p>{revision.reason}</p>}</li>
      {revision.supersedesId && <li><strong>Révision précédente {prior.data ? `· ${prior.data.labelRevision.number}` : ""}</strong>
        {prior.data && <p>{labelStates[prior.data.labelRevision.status] ?? prior.data.labelRevision.status}</p>}
        <ResourceState resource={prior} /></li>}
    </ol>
    <ResourceState resource={affected} />
    {affected.data?.affectedDishRevisions.map(item => <p key={item.id}>
      <Link href={menu}>{item.dish.name}</Link> · recette r{item.number} · {labelStates[item.status] ?? item.status}
      {item.ingredients.length > 0 && ` · ${item.ingredients.map(ingredient => ingredient.ingredientName).join(", ")}`}
    </p>)}
    {affected.data?.affectedDishRevisions.length === 0 && <p>Aucune recette liée à cette étiquette.</p>}
  </section>
}
