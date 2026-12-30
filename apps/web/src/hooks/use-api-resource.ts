"use client"

import { useCallback, useEffect, useState } from "react"
import { ApiError, apiErrorMessage, apiResponse } from "@/lib/api"

type Resource<T> = { data?: T; etag?: string; loading: boolean; error?: string; status?: number }

export function useApiResource<T>(path: string | undefined) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; path: string; value: Resource<T> }>()
  const key = `${path}:${attempt}`
  const refresh = useCallback(() => setAttempt(value => value + 1), [])

  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    async function load(endpoint: string) {
      try {
        const response = await apiResponse(endpoint, { signal })
        const data = await response.json() as T
        if (!signal.aborted) setResult({ key, path: endpoint, value: { data, etag: response.headers.get("etag")?.replace(/^W\//, "") ?? undefined, loading: false } })
      } catch (reason) {
        if (!signal.aborted) setResult({ key, path: endpoint, value: {
          error: apiErrorMessage(reason), status: reason instanceof ApiError ? reason.status : undefined, loading: false,
        } })
      }
    }
    void load(path)
    return () => controller.abort()
  }, [path, key])

  const value: Resource<T> = result?.key === key ? result.value : { ...(result?.path === path ? { data: result?.value.data, etag: result?.value.etag } : {}), loading: Boolean(path) }
  return { ...value, refresh }
}
