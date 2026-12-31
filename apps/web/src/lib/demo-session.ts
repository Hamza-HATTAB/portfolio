import { apiRequest, jsonRequest } from "./api"

let known = false
const listeners = new Set<() => void>()

export function subscribeDemoSession(update: () => void) {
  listeners.add(update)
  return () => { listeners.delete(update) }
}

export const hasKnownDemoSession = () => known
export const noKnownDemoSession = () => false

export function markDemoSession(active: boolean) {
  if (known === active) return
  known = active
  for (const update of listeners) update()
}

export async function activateDemoSession(operator = sessionStorage.getItem("portfolio-demo-operator") === "true") {
  const endpoint = operator ? "/v1/auth/dev-session/operator" : "/v1/auth/dev-session"
  const session = await apiRequest<{ workspaceId: string }>(endpoint, jsonRequest("POST"))
  sessionStorage.setItem("portfolio-demo-operator", String(operator))
  markDemoSession(true)
  return session
}
