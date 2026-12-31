"use client"

import { Summary } from "@/components/workbench/form-controls"
import { Check, Eye } from "lucide-react"
import { useState } from "react"
import { MarkedText } from "../workbench/controls"

const ingredients = "farine de blé, beurre (lait), œufs, sucre."
const precaution = "Peut contenir des amandes."

export function AllergenPublicExample() {
  const [active, setActive] = useState<"lait" | "amandes">("lait")
  const ingredientStart = ingredients.indexOf("lait")
  const precautionStart = precaution.indexOf("amandes")
  return <section className="allergen-example" aria-labelledby="allergen-example">
    <header><h2 id="allergen-example">Brioche au beurre</h2><p>Étiquette de démonstration · sélectionnez une cellule pour retrouver la mention.</p></header>
    <div className="table-scroll"><table><thead><tr><th scope="col">Plat</th><th scope="col">Lait</th><th scope="col">Amandes</th></tr></thead>
      <tbody><tr><th scope="row">Brioche au beurre</th>
        <td><button type="button" aria-pressed={active === "lait"} aria-label="Lait · Contient" onClick={() => setActive("lait")}><span className="matrix-state" data-state="contains"><Check size={15} aria-hidden />Contient</span></button></td>
        <td><button type="button" aria-pressed={active === "amandes"} aria-label="Amandes · Traces possibles" onClick={() => setActive("amandes")}><span className="matrix-state" data-state="precaution"><Eye size={15} aria-hidden />Traces possibles</span></button></td>
      </tr></tbody>
    </table></div>
    <details className="work-details">
      <Summary>Voir l’étiquette de démonstration</Summary>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="label-photo" src="/fixtures/brioche-label.png" alt="Étiquette synthétique de la brioche du lot BR-261201" />
    </details>
    <div className="label-wording" aria-live="polite">
      <section><h3>Ingrédients</h3><blockquote><MarkedText text={ingredients} ranges={active === "lait" ? [{ start: ingredientStart, end: ingredientStart + 4 }] : []} /></blockquote></section>
      <section><h3>Mention de précaution</h3><blockquote><MarkedText text={precaution} ranges={active === "amandes" ? [{ start: precautionStart, end: precautionStart + 7 }] : []} /></blockquote></section>
    </div>
  </section>
}
