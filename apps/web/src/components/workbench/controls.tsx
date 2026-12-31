"use client"

import { AlertCircle, Check, ChevronRight, Clock, X } from "lucide-react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react"
import { apiErrorMessage } from "@/lib/api"

export function Status({ children, tone = "pending" }: { children: ReactNode; tone?: "pending" | "ok" | "warning" }) {
  const Icon = tone === "ok" ? Check : tone === "warning" ? AlertCircle : Clock
  return <span className={`status status-${tone}`}><Icon size={16} aria-hidden />{children}</span>
}

export function ResourceState({ resource }: { resource: { loading: boolean; error?: string; status?: number; refresh: () => void } }) {
  if (resource.loading) return <p role="status"><Status>Chargement…</Status></p>
  if (!resource.error) return null
  return <div className="notice" role="alert">
    <Status tone="warning">{resource.status === 401 ? "Connexion requise" : resource.status === 404 ? "Ressource introuvable" : resource.error}</Status>
    {resource.status === 401 || resource.status === 403
      ? <Link href="/espaces">Accéder à un espace</Link>
      : <button type="button" onClick={resource.refresh}>Réessayer</button>}
  </div>
}

export function useAction() {
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  async function run(action: () => Promise<unknown>) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError("")
    try {
      await action()
    } catch (reason) {
      setError(apiErrorMessage(reason))
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  function submit(action: (data: FormData) => Promise<unknown>) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      void run(() => action(data))
    }
  }
  return { pending, error, run, submit }
}

export function ActionError({ error }: { error: string }) {
  return error ? <p role="alert"><Status tone="warning">{error}</Status></p> : null
}

export function Title({ eyebrow, children, actions }: { eyebrow?: string; children: ReactNode; actions?: ReactNode }) {
  return <header className="work-title"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{children}</h1></div>{actions}</header>
}

export function RowLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link className="row-link" href={href}>{children}<ChevronRight size={18} aria-hidden /></Link>
}

export function useSelection() {
  const params = useSearchParams()
  function set(changes: Record<string, string | undefined | null>) {
    const url = new URL(window.location.href)
    for (const [name, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(name, value)
      else url.searchParams.delete(name)
    }
    window.history.pushState(null, "", url)
  }
  return { get: (name: string) => params.get(name) ?? undefined, set }
}

const inspectorViewport = "(max-width: 767px)"

function subscribeToInspectorViewport(update: () => void) {
  const viewport = matchMedia(inspectorViewport)
  viewport.addEventListener("change", update)
  return () => viewport.removeEventListener("change", update)
}

export function Inspector({ title, close, children, drawer = false, busy = false, revealKey = title }: {
  title: string; close: () => void; children: ReactNode; drawer?: boolean; busy?: boolean; revealKey?: string
}) {
  const narrow = useSyncExternalStore(subscribeToInspectorViewport, () => matchMedia(inspectorViewport).matches, () => null)
  const modal = drawer || narrow
  const dialog = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const closing = useRef(false)

  useLayoutEffect(() => {
    if (modal === null) return
    const previous = document.activeElement
    const element = dialog.current
    closing.current = false
    if (element && !element.open) element.showModal()
    closeRef.current?.focus({ preventScroll: true })
    return () => {
      if (element?.open) element.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [modal])

  useLayoutEffect(() => {
    if (modal !== false) return
    const button = closeRef.current
    if (!button) return
    const bounds = button.getBoundingClientRect()
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
      button.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" })
      button.focus({ preventScroll: true })
    }
  }, [modal, revealKey])

  function dismiss() {
    if (busy || closing.current) return
    closing.current = true
    close()
  }

  if (modal === null) return null
  const content = <>
    <header><h2>{title}</h2><button ref={closeRef} type="button" className="icon-button" aria-label="Fermer le panneau" disabled={busy} onClick={dismiss}><X size={20} aria-hidden /></button></header>
    <div className="inspector-body">{children}</div>
  </>
  return modal
    ? <dialog ref={dialog} className={drawer ? "inspector-sheet drawer-sheet" : "inspector-sheet"} aria-label={title} onCancel={event => {
      event.preventDefault()
      dismiss()
    }}>{content}</dialog>
    : <aside className="inspector-side" aria-label={title} onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); dismiss() }
    }}>{content}</aside>
}

export function MarkedText({ text, ranges }: { text: string; ranges: { start?: number | null; end?: number | null }[] }) {
  const intervals: { start: number; end: number }[] = []
  for (const { start, end } of [...ranges].sort((a, b) => (a.start ?? 0) - (b.start ?? 0))) {
    if (start == null || end == null || start < 0 || end <= start || end > text.length) continue
    const last = intervals.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else intervals.push({ start, end })
  }
  let cursor = 0
  return <>{intervals.map(({ start, end }) => {
    const prefix = text.slice(cursor, start)
    cursor = end
    return <span key={start}>{prefix}<mark>{text.slice(start, end)}</mark></span>
  })}{text.slice(cursor)}</>
}
