"use client"

import { Camera, FileImage, Play, Upload } from "lucide-react"
import Image from "next/image"
import { useRef, type ReactNode } from "react"

import { imageAccept } from "@/lib/vision-upload"

export type ExtractionSource = "gemini_vision" | "fixture_fallback"
export type Capture = { src?: string; name: string; source: "Sample fixture" | "Uploaded evidence" }

export function VisionInputs<FixtureId extends string>({ fixtures, onFixture, onUpload, disabled, pending, error }: {
  fixtures: readonly { id: FixtureId; label: string }[]
  onFixture: (id: FixtureId, label: string) => void
  onUpload: (file: File) => void
  disabled: boolean
  pending?: string
  error?: string
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const fixtureSelect = useRef<HTMLSelectElement>(null)

  return (
    <div className="capture-controls">
      <div className="upload-control">
        <input ref={fileInput} type="file" hidden accept={imageAccept} aria-label="Choose a photo"
          disabled={disabled} onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ""
            if (file) onUpload(file)
          }} />
        <button type="button" className="action action-primary" disabled={disabled} onClick={() => fileInput.current?.click()}>
          <Upload size={15} aria-hidden="true" /> Upload photo
        </button>
        <span className="mono-note">JPEG / PNG / WebP</span>
      </div>
      <form className="fixture-controls" onSubmit={(event) => {
        event.preventDefault()
        const fixture = fixtures.find(({ id }) => id === fixtureSelect.current?.value)
        if (fixture) onFixture(fixture.id, fixture.label)
      }}>
        <label className="form-field">Sample fixture
          <select className="field" ref={fixtureSelect} disabled={disabled}>
            {fixtures.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <button className="action" type="submit" disabled={disabled}><Play size={14} aria-hidden="true" /> Run fixture</button>
      </form>
      <OperationFeedback pending={pending} error={error} />
    </div>
  )
}

export function EvidenceCapture({ title, capture, children }: {
  title: string
  capture?: Capture
  children: ReactNode
}) {
  return (
    <section className="evidence-capture" aria-labelledby="capture-title">
      <div className="section-bar">
        <h2 id="capture-title" className="section-heading">{title}</h2>
        <Camera size={17} aria-hidden="true" />
      </div>
      <figure className="capture-figure">
        <div className="capture-image">
          {capture?.src ? <Image src={capture.src} alt={capture.name} fill sizes="(max-width: 900px) 92vw, 45vw" unoptimized /> :
            <div className="capture-unavailable"><FileImage size={24} strokeWidth={1.4} aria-hidden="true" /><p>No image available for this record.</p></div>}
        </div>
        <figcaption>
          <span>{capture?.name ?? "Saved record"}</span>
          {capture && <span className="mono-note">{capture.source}</span>}
        </figcaption>
      </figure>
      {children}
    </section>
  )
}

export function ExtractionLabel({ source }: { source?: ExtractionSource }) {
  if (source !== "fixture_fallback") return null
  return <p className="section-message text-danger" role="status">
    The vision service returned sample data for this upload. Upload the photo again to get findings you can sign off.
  </p>
}

export function EmptyResult({ children }: { children: ReactNode }) {
  return <p className="section-message text-small text-muted-foreground">{children}</p>
}

export function InitialsField({ value, onChange, disabled }: {
  value: string
  onChange: (value: string) => void
  disabled: boolean
}) {
  return (
    <label className="form-field initials-field">
      Operator initials
      <input name="reviewerInitials" className="field" value={value} onChange={(event) => onChange(event.target.value)}
        disabled={disabled} minLength={2} maxLength={6} autoComplete="off" autoCapitalize="characters" required />
    </label>
  )
}

export function OperationFeedback({ pending, error }: { pending?: string; error?: string }) {
  return (
    <>
      <p role="status" className={pending ? "text-small text-muted-foreground" : "sr-only"}>{pending}</p>
      {error && <p role="alert" className="text-small text-danger">{error}</p>}
    </>
  )
}
