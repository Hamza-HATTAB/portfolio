"use client"

import { FileImage, FlaskConical, Upload } from "lucide-react"
import { useRef, type ReactNode } from "react"

import { imageAccept } from "@/lib/vision-upload"

export type ExtractionSource = "gemini_vision" | "fixture_fallback"

export function VisionInputs<FixtureId extends string>({ fixtures, onFixture, onUpload, disabled, pending, error, children }: {
  fixtures: readonly { id: FixtureId; label: string }[]
  onFixture: (id: FixtureId, label: string) => void
  onUpload: (file: File) => void
  disabled: boolean
  pending?: string
  error?: string
  children: ReactNode
}) {
  const fileInput = useRef<HTMLInputElement>(null)

  return (
    <section className="workspace" aria-labelledby="input-title">
      <div className="workspace-heading">
        <h2 className="text-section font-semibold tracking-tight" id="input-title">Scan input</h2>
        <span className="flex items-center gap-2 text-label text-muted-foreground">
          <FileImage className="size-3.5" aria-hidden="true" /> JPEG, PNG, WebP
        </span>
      </div>
      <div className="space-y-4 px-5 py-5">
        <div className="flex flex-wrap items-center gap-2">
          {fixtures.map(({ id, label }, index) => (
            <button key={id} type="button" className={`action ${index === 0 ? "action-primary" : ""}`}
              onClick={() => onFixture(id, label)} disabled={disabled}>
              <FlaskConical className="size-4" aria-hidden="true" /> {label}
            </button>
          ))}
          <input ref={fileInput} type="file" className="hidden" accept={imageAccept} aria-label="Choose a photo"
            disabled={disabled} onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ""
              if (file) onUpload(file)
            }} />
          <button type="button" className="action" disabled={disabled} onClick={() => fileInput.current?.click()}>
            <Upload className="size-4" aria-hidden="true" /> Upload photo
          </button>
        </div>
        <div className="text-small text-muted-foreground">{children}</div>
        <OperationFeedback pending={pending} error={error} />
      </div>
    </section>
  )
}

export function ExtractionLabel({ source }: { source?: ExtractionSource }) {
  if (source === "fixture_fallback") {
    return <p className="border-b px-5 py-3 text-small text-warning" role="status">
      Fixture fallback. The API returned sample data for this photo. Run a fixture to review sample results or retry the photo.
    </p>
  }

  return null
}

export function EmptyResult({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 px-5 py-8 text-small text-muted-foreground">
      <FileImage className="size-5 text-precision" strokeWidth={1.5} aria-hidden="true" />
      <p>{children}</p>
    </div>
  )
}

export function InitialsField({ value, onChange, disabled }: {
  value: string
  onChange: (value: string) => void
  disabled: boolean
}) {
  return (
    <label className="grid w-full max-w-44 gap-1.5 text-small">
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
