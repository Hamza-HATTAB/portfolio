"use client"

import { useEffect, useRef, useState } from "react"

import { apiErrorMessage } from "@/lib/api"

export function useConsoleOperation() {
  const active = useRef<AbortController | null>(null)
  const [feedback, setFeedback] = useState<{
    area: "input" | "review"
    pending: string
    error: string
  }>()

  useEffect(() => () => active.current?.abort(), [])

  async function run(area: "input" | "review", message: string, action: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return
    const controller = new AbortController()
    const { signal } = controller
    active.current = controller
    setFeedback({ area, pending: message, error: "" })
    try {
      await action(signal)
      if (!signal.aborted) setFeedback(undefined)
    } catch (error) {
      if (!signal.aborted) setFeedback({ area, pending: "", error: apiErrorMessage(error) })
    } finally {
      active.current = null
    }
  }

  return { feedback, busy: !!feedback?.pending, run }
}
