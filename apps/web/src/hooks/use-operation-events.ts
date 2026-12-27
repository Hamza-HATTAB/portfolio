"use client"

import { useEffect, useState } from "react"

const eventTypes = ["queued", "started", "progress", "completed", "partial", "failed", "cancelled"] as const
type OperationEventType = typeof eventTypes[number]
export type OperationEvent = { seq: number; type: OperationEventType; createdAt?: string; payload: Record<string, unknown> }
const terminal = new Set<OperationEventType>(["completed", "partial", "failed", "cancelled"])

export function useOperationEvents(path: string, enabled: boolean, active: boolean, refresh: () => void) {
  const [log, setLog] = useState<{ path: string; events: OperationEvent[] }>()
  const [transport, setTransport] = useState<{ path: string; reconnecting: boolean }>()
  useEffect(() => {
    if (!enabled) return
    const source = new EventSource(`${path}/events`)
    let poll: ReturnType<typeof setInterval> | undefined
    let attempts = 0
    let lastSequence = 0

    function stopPolling() {
      if (poll) clearInterval(poll)
      poll = undefined
    }

    source.onopen = () => {
      stopPolling()
      setTransport({ path, reconnecting: false })
    }
    source.onerror = () => {
      setTransport({ path, reconnecting: true })
      if (!active) { source.close(); return }
      if (poll || attempts >= 12) return
      poll = setInterval(() => {
        refresh()
        if (++attempts >= 12) stopPolling()
      }, 5000)
    }

    for (const type of eventTypes) {
      source.addEventListener(type, (message: MessageEvent<string>) => {
        const seq = Number(message.lastEventId)
        if (!Number.isSafeInteger(seq) || seq <= lastSequence) return
        let payload: Record<string, unknown> = {}
        try {
          const data: unknown = JSON.parse(message.data)
          if (data && typeof data === "object" && !Array.isArray(data)) payload = data as Record<string, unknown>
        } catch {
          return
        }
        const createdAt = typeof payload.createdAt === "string" && Number.isFinite(Date.parse(payload.createdAt)) ? payload.createdAt : undefined
        lastSequence = seq
        setLog(current => {
          const events = current?.path === path ? current.events : []
          return events.some(event => event.seq === seq) ? current : { path, events: [...events, { seq, type, createdAt, payload }] }
        })
        if (terminal.has(type)) {
          source.close()
          stopPolling()
          if (active) refresh()
        }
      })
    }
    return () => { source.close(); stopPolling() }
  }, [path, enabled, active, refresh])

  return { events: log?.path === path ? log.events : [], reconnecting: transport?.path === path && transport.reconnecting }
}
