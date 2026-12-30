"use client"

import { createContext, useContext, useEffect, type ReactNode } from "react"
import { useApiResource } from "@/hooks/use-api-resource"
import { apiRequest, jsonRequest, workspaceApi } from "@/lib/api"
import { ActionError, useAction } from "./controls"

export type Capability = "manage" | "operate" | "review" | "sign" | "replay"
type Session = {
  workspaceId: string
  workspaceName: string
  userId: string
  role: string
  demo: boolean
  capabilities: Record<Capability, boolean>
}

const WorkspaceSession = createContext<{ session?: Session; loading: boolean; error?: string }>({ loading: true })
export const useWorkspaceSession = () => useContext(WorkspaceSession).session

export function WorkspaceSessionProvider({ wid, children }: { wid: string; children: ReactNode }) {
  const resource = useApiResource<Session>(`${workspaceApi(wid)}/me`)
  return <WorkspaceSession.Provider value={{ session: resource.data, loading: resource.loading, error: resource.error }}>
    {children}
  </WorkspaceSession.Provider>
}

const roleLabels: Record<string, string> = {
  OWNER: "Propriétaire",
  MANAGER: "Responsable",
  OPERATOR: "Opérateur",
  REVIEWER: "Réviseur",
}

export function WorkspaceSessionStatus({ wid }: { wid: string }) {
  const { session, error, loading } = useContext(WorkspaceSession)
  const reconnect = useAction()
  const demoOperator = session?.demo ? session.role === "OPERATOR" : undefined
  useEffect(() => {
    if (demoOperator !== undefined) sessionStorage.setItem("portfolio-demo-operator", String(demoOperator))
  }, [demoOperator])
  return <>
    <div className="workspace-session" aria-label="Session">
      <strong>{session?.workspaceName ?? wid}</strong>
      {session ? <span>{roleLabels[session.role] ?? session.role} · {session.demo ? "Démonstration" : "Session authentifiée"}</span>
        : <span>{loading ? "Vérification de la session…" : "Session indisponible"}</span>}
      {error && wid !== "legacy-demo" && <a href="/espaces">Reconnecter l’espace</a>}
      {wid === "legacy-demo" && (error || session?.demo) && <button type="button" disabled={reconnect.pending}
        onClick={() => void reconnect.run(async () => {
          const operator = demoOperator ?? sessionStorage.getItem("portfolio-demo-operator") === "true"
          const endpoint = operator ? "/v1/auth/dev-session/operator" : "/v1/auth/dev-session"
          await apiRequest(endpoint, jsonRequest("POST"))
          window.location.reload()
        })}>Reconnecter la démonstration</button>}
      <ActionError error={reconnect.error} />
    </div>
  </>
}
