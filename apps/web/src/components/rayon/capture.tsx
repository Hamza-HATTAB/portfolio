"use client"

import { notifyOperationChange } from "@/lib/operation-telemetry"
import { Select } from "@/components/workbench/form-controls"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { apiRequest, jsonRequest, workspaceApi } from "@/lib/api"
import { imageAccept, uploadEvidence } from "@/lib/evidence-upload"
import { ActionError, useAction } from "../workbench/controls"

export function EvidencePicker({ file, choose }: { file?: File; choose: (file?: File) => void }) {
  const preview = useRef<HTMLImageElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const image = preview.current
    if (!file || !image) return
    const url = URL.createObjectURL(file)
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <>
    <div className="toolbar capture-tools">
      <input ref={camera} type="file" accept={imageAccept} capture="environment" aria-label="Prendre une photo" hidden onChange={event => { if (event.target.files?.[0]) choose(event.target.files[0]); event.target.value = "" }} />
      <input ref={gallery} type="file" accept={imageAccept} aria-label="Téléverser une photo" hidden onChange={event => { if (event.target.files?.[0]) choose(event.target.files[0]); event.target.value = "" }} />
      <button type="button" onClick={() => camera.current?.click()}>Prendre une photo</button>
      <button type="button" onClick={() => gallery.current?.click()}>Choisir un fichier</button>
      {file && <button type="button" onClick={() => choose(undefined)}>Retirer la photo</button>}
    </div>
    {file && <figure className="local-preview">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={preview} alt="Aperçu de la photo à envoyer" /><figcaption>{file.name}</figcaption>
    </figure>}
  </>
}

export function BayCapture({ wid, bid }: { wid: string; bid: string }) {
  const [file, setFile] = useState<File>()
  const [capturedAt, setCapturedAt] = useState("")
  const [coverage, setCoverage] = useState("PARTIAL")
  const action = useAction()
  const router = useRouter()
  const staged = useRef<{ file: File; assetId: string; keys: Map<string, string> } | null>(null)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void action.run(async () => {
      if (!file) return
      let capture = staged.current
      if (capture?.file !== file) {
        const asset = await uploadEvidence(wid, "rayon", file)
        capture = { file, assetId: asset.id, keys: new Map() }
        staged.current = capture
      }
      const instant = new Date(capturedAt).toISOString()
      const identity = `${coverage}:${instant}`
      const key = capture.keys.get(identity) ?? crypto.randomUUID()
      capture.keys.set(identity, key)
      const { assetId } = capture
      const audit = await apiRequest<{ id: string }>(`${workspaceApi(wid)}/rayon/bays/${bid}/audits`,
        jsonRequest("POST", { assetId, capturedAt: instant, coverage }, { "Idempotency-Key": key }))
      notifyOperationChange(wid)
      router.push(`/rayonpulse/w/${wid}/audits/${audit.id}`)
    })
  }

  return <section className="capture-work">
    <h2>Photographier la baie</h2>
    <form className="work-form" onSubmit={submit}>
      <fieldset disabled={action.pending}><legend>Photo de la baie</legend><EvidencePicker file={file} choose={selected => {
        setFile(selected)
        const now = new Date()
        setCapturedAt(new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16))
      }} /></fieldset>
      <label>Date et heure de capture (heure locale)
        <input type="datetime-local" value={capturedAt} required onChange={event => setCapturedAt(event.target.value)} disabled={action.pending} />
      </label>
      <label>Couverture <Select value={coverage} onChange={event => setCoverage(event.target.value)} disabled={action.pending}>
        <option value="PARTIAL">Vue partielle</option><option value="FULL_BAY">Baie entière</option>
      </Select></label>
      <button className="primary" disabled={!file || action.pending}>{action.pending ? "Envoi en cours…" : "Lancer l’audit"}</button>
      <ActionError error={action.error} />
    </form>
  </section>
}
