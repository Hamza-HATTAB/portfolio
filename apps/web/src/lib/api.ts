export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly requestId?: string) {
    super(message)
  }
}

export const workspaceApi = (wid: string) => `/v1/workspaces/${encodeURIComponent(wid)}`

export function queryString(params: Record<string, string | undefined>) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value)
  return query.size ? `?${query}` : ""
}

export async function apiResponse(path: string, options?: RequestInit) {
  const timeout = AbortSignal.timeout(60_000)
  const response = await fetch(path, {
    ...options,
    cache: "no-store",
    signal: options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  })
  if (!response.ok) {
    const error: { message?: string | string[]; requestId?: string } | null = await response.json().catch(() => null)
    const message = Array.isArray(error?.message) ? error.message.join(", ") : error?.message
    throw new ApiError(message || `Erreur du service (${response.status}).`, response.status, error?.requestId || response.headers.get("x-request-id") || undefined)
  }
  return response
}

export async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await apiResponse(path, options)
  return response.status === 204 ? undefined as T : response.json()
}

export function jsonRequest(method: string, body?: object, headers?: HeadersInit): RequestInit {
  const outgoing = new Headers(headers)
  if (body) outgoing.set("Content-Type", "application/json")
  return { method, headers: outgoing, body: body ? JSON.stringify(body) : undefined }
}

export function apiErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 412) return "Cette version a changé. Rechargez la fiche avant de reprendre la revue."
    if (error.status === 403) return "Votre rôle ne permet pas cette action dans cet espace."
    return error.requestId ? `${error.message} (réf. ${error.requestId})` : error.message
  }
  if (error instanceof Error && error.name === "TimeoutError") return "Le service tarde à répondre."
  if (error instanceof TypeError) return "Connexion au service impossible. Réessayez."
  return error instanceof Error ? error.message : "Une erreur inattendue est survenue."
}

export function downloadFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function downloadApiFile(path: string, filename: string, signal?: AbortSignal) {
  const response = await apiResponse(path, { signal })
  const file = await response.blob()
  signal?.throwIfAborted()
  downloadFile(file, filename)
}

export function safeHttpUrl(value?: string | null) {
  try {
    const url = new URL(value ?? "")
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch {
    return undefined
  }
}

export function formatDate(value: string, timeZone = "Europe/Paris", time = false) {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium", ...(time && { timeStyle: "short" }), timeZone,
  }).format(new Date(value))
}

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" })
export const formatCents = (value?: number | null) => value == null ? "Non renseigné" : euros.format(value / 100)
