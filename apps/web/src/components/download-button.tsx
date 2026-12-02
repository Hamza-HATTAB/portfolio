"use client"

import { Download } from "lucide-react"
import type { ReactNode } from "react"

import { useConsoleOperation } from "@/hooks/use-console-operation"
import { downloadApiFile } from "@/lib/api"

export function DownloadButton({ path, filename, children }: { path?: string; filename: string; children: ReactNode }) {
  const operation = useConsoleOperation()

  return (
    <div className="download-control">
      <button type="button" className="action" disabled={!path || operation.busy} onClick={() => {
        if (path) void operation.run("input", "Preparing download…", (signal) => downloadApiFile(path, filename, signal))
      }}>
        <Download size={15} aria-hidden="true" />
        {operation.busy ? "Preparing download…" : children}
      </button>
      {operation.feedback?.error && <p role="alert" className="text-small text-danger">{operation.feedback.error}</p>}
    </div>
  )
}
