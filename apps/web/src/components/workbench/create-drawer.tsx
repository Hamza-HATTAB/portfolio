"use client"

import { useState, type ReactNode } from "react"
import { ActionError, Inspector, useAction } from "./controls"

export function CreateDrawer({ title, submitLabel = "Enregistrer", save, children }: {
  title: string; submitLabel?: string; save: (data: FormData) => Promise<unknown>; children: ReactNode
}) {
  const action = useAction()
  return <ActionDrawer title={title} busy={action.pending}>{close =>
    <form className="work-form" onSubmit={action.submit(async form => {
      await save(form)
      close()
    })}>
      <fieldset className="drawer-fields" disabled={action.pending}>{children}</fieldset>
      <button className="primary" disabled={action.pending}>{action.pending ? "Enregistrement…" : submitLabel}</button>
      <ActionError error={action.error} />
    </form>
  }</ActionDrawer>
}

export function ActionDrawer({ title, busy = false, children }: {
  title: string; busy?: boolean; children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return <>
    <button type="button" className="primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>{title}</button>
    {open && <Inspector drawer title={title} close={close} busy={busy}>{children(close)}</Inspector>}
  </>
}
