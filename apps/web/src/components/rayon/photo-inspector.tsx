"use client"

import { useState } from "react"
import type { Observation } from "./types"

export function PhotoInspector({ src, alt, observations = [], selected, onSelect }: {
  src: string; alt: string; observations?: Observation[]; selected?: Observation; onSelect?: (id: string) => void
}) {
  const [failed, setFailed] = useState(false)
  const [size, setSize] = useState<{ width: number; height: number }>()
  const box = selected?.box
  if (failed) return <p className="notice" role="status">Photographie indisponible.</p>
  const canCrop = box && box.w > 0 && box.h > 0 && size
  return <>
    <div className="shelf-photo">
      {/* Evidence is served by the authenticated route. Its dimensions come from the file. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} onError={() => setFailed(true)}
        onLoad={event => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
      {onSelect && observations.flatMap(item => item.box ? [<button type="button" className="photo-region" key={item.id}
        style={{ left: `${item.box.x * 100}%`, top: `${item.box.y * 100}%`, width: `${item.box.w * 100}%`, height: `${item.box.h * 100}%` }}
        aria-pressed={selected?.id === item.id} aria-label={`Repère ${item.ordinal + 1} · ${item.rawText}`} onClick={() => onSelect(item.id)}>
        <span>{item.ordinal + 1}</span>
      </button>] : [])}
    </div>
    {canCrop && <div className="tag-crop" role="img" aria-label={`Agrandissement : ${selected.rawText}`}
      style={{
        aspectRatio: (size.width * box.w) / (size.height * box.h),
        backgroundImage: `url("${src}")`, backgroundSize: `${100 / box.w}% ${100 / box.h}%`,
        backgroundPosition: `${box.w === 1 ? 0 : 100 * box.x / (1 - box.w)}% ${box.h === 1 ? 0 : 100 * box.y / (1 - box.h)}%`,
      }} />}
    {selected && !box && <p>Aucun repère de zoom enregistré pour cette étiquette.</p>}
  </>
}
