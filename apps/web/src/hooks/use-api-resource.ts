"use client"

import { useEffect, useState } from "react"
import { apiErrorMessage, apiRequest } from "@/lib/api"

export function useApiResource<T>(path: string, refreshInterval?: number) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout>

    async function load() {
      try {
        const result = await apiRequest<T>(path, { signal })
        if (!signal.aborted) {
          setData(result)
          setError("")
        }
      } catch (reason) {
        if (!signal.aborted) setError(apiErrorMessage(reason))
      } finally {
        if (!signal.aborted) {
          setLoading(false)
          if (refreshInterval) timer = setTimeout(load, refreshInterval)
        }
      }
    }

    void load()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [path, attempt, refreshInterval])

  function refresh() {
    setLoading(true)
    setError("")
    setAttempt((value) => value + 1)
  }

  return { data, loading, error, refresh }
}
