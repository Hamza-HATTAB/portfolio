"use client"

import { Check, Eye } from "lucide-react"
import { useState } from "react"
import { MarkedText } from "../workbench/controls"

const ingredients = "Farine de froment (ble), beurre concentre (lait) 22%, oeufs frais, sucre, levain naturel, sel de Guerande."
const precaution = "Peut contenir des traces de noisettes, amandes et soja."

export function AllergenPublicExample() {
  const [active, setActive] = useState<"lait" | "soja">("lait")
  const ingredientStart = ingredients.indexOf("lait")
  const precautionStart = precaution.indexOf("soja")
  return <section className="allergen-example" aria-labelledby="allergen-example">
    <header><h2 id="allergen-example">Brioche au beurre</h2><p>Étiquette de démonstration · sélectionnez une cellule pour retrouver la mention.</p></header>
    <div className="table-scroll"><table><thead><tr><th scope="col">Plat</th><th scope="col">Lait</th><th scope="col">Soja</th></tr></thead>
      <tbody><tr><th scope="row">Brioche au beurre</th>
        <td><button type="button" aria-pressed={active === "lait"} aria-label="Lait · Contient" onClick={() => setActive("lait")}><span className="matrix-state"><Check size={15} aria-hidden />Contient</span></button></td>
        <td><button type="button" aria-pressed={active === "soja"} aria-label="Soja · Traces possibles" onClick={() => setActive("soja")}><span className="matrix-state"><Eye size={15} aria-hidden />Traces possibles</span></button></td>
      </tr></tbody>
    </table></div>
    <div className="label-wording" aria-live="polite">
      <section><h3>Ingrédients</h3><blockquote><MarkedText text={ingredients} ranges={active === "lait" ? [{ start: ingredientStart, end: ingredientStart + 4 }] : []} /></blockquote></section>
      <section><h3>Mention de précaution</h3><blockquote><MarkedText text={precaution} ranges={active === "soja" ? [{ start: precautionStart, end: precautionStart + 4 }] : []} /></blockquote></section>
    </div>
  </section>
}
