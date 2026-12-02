export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001").replace(/\/+$/, "")

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function apiResponse(path: string, options?: RequestInit) {
  const timeout = AbortSignal.timeout(60_000)
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    cache: "no-store",
    signal: options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  })

  if (!response.ok) {
    const error: { message?: string | string[] } | null = await response.json().catch(() => null)
    const message = Array.isArray(error?.message) ? error.message.join(", ") : error?.message
    throw new ApiError(message || `API returned HTTP ${response.status}.`, response.status)
  }

  return response
}

export async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  return (await apiResponse(path, options)).json()
}

export async function downloadApiFile(path: string, filename: string, signal?: AbortSignal) {
  const response = await apiResponse(path, { signal })
  const file = await response.blob()
  signal?.throwIfAborted()
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function apiPost<T>(path: string, body?: object, signal?: AbortSignal) {
  return apiRequest<T>(path, {
    method: "POST",
    signal,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })
}

export function apiErrorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.name === "TimeoutError") return "The API took too long to respond."
  if (error instanceof TypeError) return "Could not reach the API. Check the connection and try again."
  return error instanceof Error ? error.message : "Unexpected API error."
}
