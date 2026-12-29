"use client"

import Image from "next/image"
import { useState } from "react"
import { Inspector } from "../workbench/controls"
import { PhotoInspector } from "../rayon/photo-inspector"

export function ProjectPhoto({ src, title }: { src: string; title: string }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="project-photo-button" aria-haspopup="dialog" aria-label={`Inspecter · ${title}`} onClick={() => setOpen(true)}>
      <Image src={src} alt="" width={360} height={216} unoptimized />
    </button>
    {open && <Inspector title={title} drawer close={() => setOpen(false)}><PhotoInspector src={src} alt={title} /></Inspector>}
  </>
}
