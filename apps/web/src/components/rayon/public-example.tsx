"use client"

import { useState } from "react"
import { formatCents } from "@/lib/api"
import { PhotoInspector } from "./photo-inspector"
import type { Observation } from "./types"

const tag: Observation = {
  id: "demo-tag", ordinal: 0, rawText: "Étiquette d’exercice", shelfCents: 349, box: { x: 0.48, y: 0.54, w: 0.15, h: 0.12 },
}
const source = "https://commons.wikimedia.org/wiki/File:Shelves_of_an_IGA_store.jpg"
const photo = "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3c/Shelves_of_an_IGA_store.jpg/960px-Shelves_of_an_IGA_store.jpg"

export function RayonPublicExample() {
  const [selected, setSelected] = useState(false)
  return <section className="shelf-example" aria-labelledby="rayon-example">
    <figure><PhotoInspector alt="Photographie des rayons d’un magasin IGA" src={photo} observations={[tag]} selected={selected ? tag : undefined} onSelect={() => setSelected(true)} />
      <figcaption>Wilfredor, 2018 · <a href={source}>Photographie originale</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a> · repère et recadrage de démonstration</figcaption>
    </figure>
    <div className="shelf-example-copy">
      <h2 id="rayon-example">Un prix à corriger</h2>
      <p>Exercice sur une photo de rayon, avec des prix simulés.</p>
      <button type="button" aria-expanded={selected} onClick={() => setSelected(!selected)}>Examiner l’étiquette</button>
      {selected && <div className="evidence-stack price-rule">
        <p>Prix affiché dans l’exercice · <strong>{formatCents(349)}</strong></p>
        <p>Prix de base du magasin fictif · <strong>{formatCents(299)}</strong></p>
        <p>Action · Corriger le prix affiché de {formatCents(50)}.</p>
      </div>}
    </div>
  </section>
}
