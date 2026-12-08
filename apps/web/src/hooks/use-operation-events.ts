"use client"

import { useEffect } from "react"

export function useOperationEvents(path: string, active: boolean, refresh: () => void) {
  useEffect(() => {
    if (!active) return
    const source = new EventSource(`${path}/events`)
    function update() { refresh() }
    for (const event of ["started", "progress", "completed", "partial", "failed", "cancelled", "reviewed"]) {
      source.addEventListener(event, update)
    }
    return () => source.close()
  }, [active, path, refresh])
}
