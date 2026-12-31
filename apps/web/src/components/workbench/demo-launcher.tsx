"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import { activateDemoSession, hasKnownDemoSession, markDemoSession } from "@/lib/demo-session"
import { notifyOperationChange } from "@/lib/operation-telemetry"
import { apiRequest, ApiError, jsonRequest, workspaceApi } from "@/lib/api"
import { demoWorkspace, scenarioDestination, scenarios, type Scenario, type ScenarioManifest } from "@/lib/demo-scenarios"
import { ActionError, useAction } from "./controls"

export function DemoLauncher({ scenario, wid = demoWorkspace, manifest, publicEntry = false, mode = publicEntry ? "both" : "replay" }: {
  scenario: Scenario; wid?: string; manifest?: NonNullable<ScenarioManifest["scenarios"]>; publicEntry?: boolean; mode?: "open" | "replay" | "both"
}) {
  const path = `${workspaceApi(wid)}/demo/scenarios`
  const router = useRouter()
  const action = useAction()
  const [navigating, startTransition] = useTransition()
  const pending = action.pending || navigating
  const key = useRef<string>(null)
  const [opening, setOpening] = useState<"open" | "replay">()
  const navigate = (href: string) => startTransition(() => router.push(href))
  const item = scenarios[scenario]
  function open(replay: boolean) {
    if (pending) return
    void action.run(async () => {
      setOpening(replay ? "replay" : "open")
      let data = manifest
      if (!data) {
        if (publicEntry && !hasKnownDemoSession()) await activateDemoSession()
        const read = () => apiRequest<ScenarioManifest>(path)
        const response = await read().catch(async error => {
          if (!publicEntry || !(error instanceof ApiError) || ![401, 403].includes(error.status)) throw error
          await activateDemoSession()
          return read()
        })
        if (!response.scenarios) throw new Error("Les données de démonstration ne sont pas installées.")
        data = response.scenarios
        if (publicEntry) markDemoSession(true)
      }
      if (!replay) {
        navigate(scenarioDestination(wid, item.product, data))
        return
      }
      key.current ??= crypto.randomUUID()
      try {
        const result = await apiRequest<{ id: string }>(`${path}/${scenario}`, jsonRequest("POST", undefined, { "Idempotency-Key": key.current }))
        key.current = null
        notifyOperationChange(wid)
        navigate(scenarioDestination(wid, item.product, data, result.id))
      } catch (error) {
        if (error instanceof ApiError && [400, 401, 403, 404, 422].includes(error.status)) key.current = null
        throw error
      }
    })
  }

  return <div className="demo-launch-actions">
    <div className="toolbar">
      {mode !== "replay" && <LaunchButton primary label="Ouvrir la démo" pendingLabel="Ouverture…" disabled={pending}
        busy={pending && opening === "open"} onClick={() => open(false)} />}
      {mode !== "open" && <LaunchButton label={item.replay} pendingLabel="Lancement…" disabled={pending}
        busy={pending && opening === "replay"} onClick={() => open(true)} />}
    </div>
    {pending && <p role="status">Ouverture du scénario…</p>}
    <ActionError error={action.error} />
    {publicEntry && action.error && <Link href={`/${item.product}`}>Voir l’exemple public</Link>}
  </div>
}

function LaunchButton({ label, pendingLabel, busy, disabled, primary, onClick }: {
  label: string; pendingLabel: string; busy: boolean; disabled: boolean; primary?: boolean; onClick: () => void
}) {
  return <button type="button" className={`demo-launch-button${primary ? " primary" : ""}`} aria-busy={busy} disabled={disabled} onClick={onClick}>
    <span aria-hidden className="demo-launch-sizer">{label}</span>
    <span>{busy ? pendingLabel : label}</span>
  </button>
}
