"use client"

import { X, ZoomIn, ZoomOut } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import type { Observation } from "./types"

export function PhotoInspector({ src, alt, observations = [], selected, onSelect, allowZoom = true, allowLightbox = false }: {
  src: string; alt: string; observations?: Observation[]; selected?: Observation; onSelect?: (id: string) => void; allowZoom?: boolean; allowLightbox?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const [size, setSize] = useState<{ width: number; height: number }>()
  const [zoom, setZoom] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [lightboxScale, setLightboxScale] = useState(1)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (!allowLightbox || !lightboxOpen) return
    const previous = document.activeElement
    const element = dialogRef.current
    const opener = openerRef.current
    if (element && !element.open) element.showModal()
    closeRef.current?.focus({ preventScroll: true })
    return () => {
      if (element?.open) element.close()
      if (opener?.isConnected) opener.focus({ preventScroll: true })
      else if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [allowLightbox, lightboxOpen])

  const box = selected?.box
  if (failed) return <p className="notice" role="status">Photographie indisponible.</p>
  const canCrop = box && box.w > 0 && box.h > 0 && size
  const renderOverlays = (interactive: boolean) => <>
    {interactive && onSelect && observations.flatMap(item => item.box ? [<button type="button" className="photo-region" key={item.id}
      style={{ left: `${item.box.x * 100}%`, top: `${item.box.y * 100}%`, width: `${item.box.w * 100}%`, height: `${item.box.h * 100}%` }}
      data-edge-top={item.box.y < 0.08}
      data-edge-right={item.box.x + item.box.w > 0.92}
      aria-pressed={selected?.id === item.id} aria-label={`Repère ${item.ordinal + 1} · ${item.rawText}`} onClick={() => onSelect(item.id)}>
      <span>{item.ordinal + 1}</span>
    </button>] : [])}
    {(!interactive || !onSelect) && box && <span className="photo-region static-region" aria-hidden style={{
      left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%`,
    }} />}
  </>

  return <>
    <div className="photo-viewport" data-zoom={allowZoom && zoom}>
    <div className="shelf-photo" data-spotlight={!!box}>
      {/* Evidence is served by the authenticated route. Its dimensions come from the file. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} onError={() => setFailed(true)}
        onLoad={event => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
      {renderOverlays(true)}
    </div>
    </div>
    {allowZoom && size && (allowLightbox ? <>
      <button ref={openerRef} type="button" aria-haspopup="dialog" aria-expanded={lightboxOpen} onClick={() => { setLightboxScale(1); setLightboxOpen(true) }}>
        Agrandir la photographie
      </button>
      {lightboxOpen && <dialog ref={dialogRef} className="photo-lightbox" aria-label={alt} onCancel={event => {
        event.preventDefault()
        setLightboxOpen(false)
      }}>
        <header className="photo-lightbox-head">
          <div className="toolbar">
            <button type="button" onClick={() => setLightboxScale(value => Math.max(1, Number((value - 0.5).toFixed(1))))} disabled={lightboxScale <= 1} aria-label="Réduire le zoom">
              <ZoomOut size={16} aria-hidden /> 100 %
            </button>
            <button type="button" aria-pressed={lightboxScale === 1.5} onClick={() => setLightboxScale(1.5)}>150 %</button>
            <button type="button" aria-pressed={lightboxScale === 2} onClick={() => setLightboxScale(2)}>
              <ZoomIn size={16} aria-hidden /> 200 %
            </button>
          </div>
          <button ref={closeRef} type="button" className="icon-button" aria-label="Fermer l’aperçu plein écran" onClick={() => setLightboxOpen(false)}>
            <X size={20} aria-hidden />
          </button>
        </header>
        <div className="photo-lightbox-stage">
          <div className="shelf-photo lightbox-photo" data-spotlight={!!box} style={{ width: `${lightboxScale * 100}%` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={alt} />
            {renderOverlays(false)}
          </div>
        </div>
      </dialog>}
    </> : <button type="button" aria-pressed={zoom} onClick={() => setZoom(value => !value)}>
      {zoom ? "Revenir au cadrage initial" : "Agrandir la photographie"}
    </button>)}
    {canCrop && <div className="tag-crop" role="img" aria-label={`Agrandissement : ${selected.rawText}`}
      style={{
        aspectRatio: (size.width * box.w) / (size.height * box.h),
        backgroundImage: `url("${src}")`, backgroundSize: `${100 / box.w}% ${100 / box.h}%`,
        backgroundPosition: `${box.w === 1 ? 0 : 100 * box.x / (1 - box.w)}% ${box.h === 1 ? 0 : 100 * box.y / (1 - box.h)}%`,
      }} />}
    {selected && !box && <p>Aucun repère de zoom enregistré pour cette étiquette.</p>}
  </>
}
