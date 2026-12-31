"use client"

import { useState } from "react"
import { formatCents } from "@/lib/api"
import { PhotoInspector } from "./photo-inspector"
import type { Observation } from "./types"

const tag: Observation = {
  id: "demo-tag", ordinal: 0, rawText: "Muesli", shelfCents: 399, box: { x: 0.1, y: 0.7, w: 0.2, h: 0.1805555556 },
}
const photo = "/fixtures/bay-a04.png"

export function RayonPublicExample() {
  const [selected, setSelected] = useState(false)
  return <section className="shelf-example" aria-labelledby="rayon-example">
    <figure><PhotoInspector alt="Baie A04 de l’épicerie fictive Lyon Presqu’île" src={photo} observations={[tag]} selected={selected ? tag : undefined} onSelect={() => setSelected(value => !value)} />
      <figcaption>Image synthétique · Baie A04</figcaption>
    </figure>
    <div className="shelf-example-copy">
      <h2 id="rayon-example">Un prix à corriger</h2>
      <p>Étiquette de muesli 500 g · 2900400000014.</p>
      <button type="button" aria-expanded={selected} onClick={() => setSelected(!selected)}>Examiner l’étiquette</button>
      {selected && <div className="evidence-stack price-rule">
        <p>Prix affiché dans l’exercice · <strong>{formatCents(399)}</strong></p>
        <p>Prix de base du magasin fictif · <strong>{formatCents(349)}</strong></p>
        <p>Action · Corriger le prix affiché de {formatCents(50)}.</p>
      </div>}
    </div>
  </section>
}
