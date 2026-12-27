"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useRef } from "react"
import { apiRequest, ApiError, jsonRequest, workspaceApi } from "@/lib/api"
import { demoWorkspace, scenarioDestination, scenarios, type Scenario, type ScenarioManifest } from "@/lib/demo-scenarios"
import { ActionError, useAction } from "./controls"

export function DemoLauncher({ scenario, wid = demoWorkspace, manifest, publicEntry = false, mode = publicEntry ? "both" : "replay" }: {
  scenario: Scenario; wid?: string; manifest?: NonNullable<ScenarioManifest["scenarios"]>; publicEntry?: boolean; mode?: "open" | "replay" | "both"
}) {
  const path = `${workspaceApi(wid)}/demo/scenarios`
  const router = useRouter()
  const action = useAction()
  const key = useRef<string>(null)
  const item = scenarios[scenario]
  function open(replay: boolean) {
    void action.run(async () => {
      let data = manifest
      if (!data) {
        const read = () => apiRequest<ScenarioManifest>(path)
        const response = await read().catch(async error => {
          if (!publicEntry || !(error instanceof ApiError) || ![401, 403].includes(error.status)) throw error
          const operator = sessionStorage.getItem("portfolio-demo-operator") === "true"
          await apiRequest(operator ? "/v1/auth/dev-session/operator" : "/v1/auth/dev-session", jsonRequest("POST"))
          return read()
        })
        if (!response.scenarios) throw new Error("Les données de démonstration ne sont pas installées.")
        data = response.scenarios
      }
      if (!replay) {
        router.push(scenarioDestination(wid, item.product, data))
        return
      }
      key.current ??= crypto.randomUUID()
      try {
        const result = await apiRequest<{ id: string }>(`${path}/${scenario}`, jsonRequest("POST", undefined, { "Idempotency-Key": key.current }))
        key.current = null
        router.push(scenarioDestination(wid, item.product, data, result.id))
      } catch (error) {
        if (error instanceof ApiError && [400, 401, 403, 404, 422].includes(error.status)) key.current = null
        throw error
      }
    })
  }

  return <div className="demo-launch-actions">
    <div className="toolbar">
      {mode !== "replay" && <button type="button" className="primary" disabled={action.pending} onClick={() => open(false)}>Ouvrir la démo</button>}
      {mode !== "open" && <button type="button" disabled={action.pending} onClick={() => open(true)}>{item.replay}</button>}
    </div>
    {action.pending && <p role="status">Ouverture du scénario…</p>}
    <ActionError error={action.error} />
    {publicEntry && action.error && <Link href={`/${item.product}`}>Voir l’exemple public</Link>}
  </div>
}
