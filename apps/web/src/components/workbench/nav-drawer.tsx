"use client"

import { Menu } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Inspector } from "./controls"

export function NavDrawer({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return <div className="nav-drawer">
    <button className="icon-button" type="button" aria-label="Ouvrir le menu" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <Menu size={20} aria-hidden />
    </button>
    {open && <Inspector title="Menu de navigation" drawer close={close}>
      <nav className="drawer-links" aria-label="Destinations">{children(close)}</nav>
    </Inspector>}
  </div>
}
