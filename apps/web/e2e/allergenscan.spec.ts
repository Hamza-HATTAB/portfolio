import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { expect, test } from "@playwright/test"
import { EU_ALLERGEN_CATEGORIES, EU_ALLERGEN_LABELS_FR } from "@portfolio/contracts"
import type { Affected, Cell, Establishment, Evidence, Matrix, Revision, Scan } from "../src/components/allergen/types"
import { api, expectFocusRing, expectNoPageOverflow, inspector, json, mockApi, time, workspaceId } from "./workspace-fixture"

const establishment = { id: "cuisine", code: "LY", name: "Cuisine de Lyon", timeZone: "Europe/Paris" } satisfies Establishment
const ingredients = "Farine de blé, beurre (lait), œufs."
const precaution = "Peut contenir des traces de soja."
const evidence = [
  { id: "milk", category: "MILK", substanceFr: "lait", section: "INGREDIENT", sourceField: "ingredientsTextFr", originalQuote: "lait", startOffset: ingredients.indexOf("lait"), endOffset: ingredients.indexOf("lait") + 4, basis: "DECLARED", decision: "CONFIRMED" },
  { id: "soy", category: "SOYBEANS", substanceFr: "soja", section: "PRECAUTIONARY", sourceField: "precautionaryTextFr", originalQuote: "soja", startOffset: precaution.indexOf("soja"), endOffset: precaution.indexOf("soja") + 4, basis: "DECLARED", decision: "CONFIRMED" },
] satisfies Evidence[]
const rawSections = { ingredientsTextFr: ingredients, precautionaryTextFr: precaution }
const deliveryLine = {
  id: "line-1", lotCode: "BR-042", supplierProduct: { id: "product-1", name: "Brioche fournisseur", supplierRef: "BR01" },
  delivery: {
    receivedAt: time, deliveryRef: "DEL01", supplier: { id: "bakery", name: "Boulangerie Rhône", code: "BR" }, establishment,
  },
}
const scan = {
  id: "label-a", assetId: "brioche", sha256: "a".repeat(64), establishmentId: establishment.id, deliveryLine,
  extractionStatus: "COMPLETE", rawSections, dateWording: "DDM 11/2026", createdAt: time,
} satisfies Scan
const otherScan = { ...scan, id: "label-b", deliveryLine: { ...deliveryLine, id: "line-2", lotCode: "BR-073" } }
const revision = {
  id: "revision-1", version: 2, number: 1, status: "SIGNED", signedAt: time, correctedSections: rawSections,
  dateWording: "DDM 11/2026", dateKind: "DDM", dateValue: "2026-11", dateDecision: "ACCEPTED", datePrecision: "MONTH", createdAt: time,
} satisfies Revision
const dish = {
  dishId: "brioche-beurre", dishName: "Brioche au beurre", dishCategory: "Dessert", dishRevisionId: "recette-2",
  dishRevisionNumber: 2, status: "PUBLISHED", recipeCompleteness: "COMPLETE", publishedAt: time,
  cells: EU_ALLERGEN_CATEGORIES.map((category): Cell => {
    const source = evidence.find(match => match.category === category)
    return {
      category, contains: category === "MILK", mayContain: category === "SOYBEANS", unresolved: false,
      blankLabel: source ? null : "Aucune déclaration relevée",
      evidenceIds: source ? [source.id] : [], specificSubstances: source ? [source.substanceFr] : [],
    }
  }),
}
const past = "2026-09-01T10:00:00.000Z"
const allergen = `${api}/allergen`
const matrix = `${allergen}/establishments/${establishment.id}/matrix`
const establishmentRoute = `/allergenscan/w/${workspaceId}/establishments/${establishment.id}`
const photo = resolve(__dirname, "../public/fixtures/brioche-label.svg")

test("moves across all 14 allergens, traces the French wording, and exports a historical recipe", async ({ page }) => {
  const evidenceCategories = new Set<string | null>()
  const { unhandled } = await mockApi(page, {
    [`GET ${matrix}`]: (route, url) => {
      const asOf = url.searchParams.get("asOf")
      const value: Matrix = {
        items: [asOf ? { ...dish, dishRevisionId: "recette-1", dishRevisionNumber: 1, publishedAt: past } : dish],
        establishment, categories: [...EU_ALLERGEN_CATEGORIES], asOf: asOf ?? time, nextCursor: null,
      }
      return route.fulfill({ json: value })
    },
    [`GET ${allergen}/scans`]: json({ items: [scan], nextCursor: null }),
    [`GET ${allergen}/dish-revisions/${dish.dishRevisionId}/evidence`]: (route, url) => {
      const category = url.searchParams.get("category")
      evidenceCategories.add(category)
      return route.fulfill({ json: { dishRevision: { establishmentId: establishment.id }, items: [{
        revision, scanId: scan.id, source: "LIVE", deliveryLine,
        evidence: evidence.filter(item => item.category === category),
      }] } })
    },
    [`GET ${matrix}/export.csv`]: (route, url) => {
      expect(url.searchParams.get("asOf")).toBe(past)
      expect(url.searchParams.get("locale")).toBe("fr")
      return route.fulfill({
        contentType: "text/csv",
        body: [
          ["Établissement", "Plat", "Catégorie", "Révision", "Date de publication", "Date du relevé", "Complétude de la recette", "État de la revue", ...EU_ALLERGEN_CATEGORIES.map(key => EU_ALLERGEN_LABELS_FR[key])],
          [establishment.code, dish.dishName, dish.dishCategory, "1", past, past, "Complète", "Publiée",
            ...dish.cells.map(cell => cell.contains ? "Contient" : cell.mayContain ? "Traces possibles" : "Aucune déclaration relevée")],
        ].map(row => row.map(value => `"${value ?? ""}"`).join(",")).join("\r\n") + "\r\n",
      })
    },
  })

  await page.goto(`${establishmentRoute}/menu`)
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(248, 245, 238)")
  const table = page.getByRole("table", { name: "Allergènes déclarés par plat" })
  await expect(table.getByRole("columnheader")).toHaveCount(15)
  await expect(table.getByRole("columnheader", { name: "Plat" })).toHaveCSS("position", "sticky")
  const blank = table.getByRole("button", { name: /Céréales contenant du gluten · Aucune déclaration relevée/ })
  const soy = table.getByRole("button", { name: "Brioche au beurre · Soja · Traces possibles" })
  const milk = table.getByRole("button", { name: "Brioche au beurre · Lait · Contient" })
  const edit = table.getByRole("button", { name: "Modifier Brioche au beurre" })
  await edit.focus()
  await page.keyboard.press("Tab")
  await expectFocusRing(blank)
  await expect(milk).toHaveAttribute("tabindex", "-1")
  for (let index = 0; index < EU_ALLERGEN_CATEGORIES.indexOf("SOYBEANS"); index++) await page.keyboard.press("ArrowRight")
  await expectFocusRing(soy)
  await page.keyboard.press("ArrowRight")
  await expectFocusRing(milk)
  await expect(milk.locator("svg[aria-hidden=true]")).toHaveCount(1)
  await page.keyboard.press("Enter")

  const milkPanel = inspector(page, "Brioche au beurre · Lait")
  await expect(milkPanel.getByText(/Lot BR-042/)).toBeVisible()
  await expect(milkPanel.getByRole("heading", { name: "Ingrédients" }).first()).toBeVisible()
  await expect(milkPanel.locator("mark").first()).toHaveText("lait")
  await page.keyboard.press("Escape")
  await expect(milkPanel).toBeHidden()
  await soy.press("Enter")
  const soyPanel = inspector(page, "Brioche au beurre · Soja")
  await expect(soyPanel.getByRole("heading", { name: "Mention de précaution" }).first()).toBeVisible()
  await expect(soyPanel.locator("mark").first()).toHaveText("soja")
  expect([...evidenceCategories].sort()).toEqual(["MILK", "SOYBEANS"])
  await page.keyboard.press("Escape")
  await expect(soyPanel).toBeHidden()
  await expectNoPageOverflow(page)

  await page.getByRole("button", { name: "Vue salle" }).press("Enter")
  await expect(page.getByRole("heading", { name: "Information allergènes en salle" })).toBeVisible()
  await expect(table.getByText("Traces possibles", { exact: true })).toBeVisible()
  await expect(edit).toHaveCount(0)
  await expect(table.getByRole("button")).toHaveCount(0)

  await page.getByRole("button", { name: "Vue interne" }).press("Enter")
  await page.getByRole("button", { name: "Ajouter un plat" }).press("Enter")
  const editor = page.getByRole("dialog", { name: "Ajouter un plat" })
  await expect(editor.getByRole("button", { name: "Fermer le panneau" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(editor).toBeHidden()

  await page.getByLabel("Date du relevé (UTC)").fill(past.slice(0, 16))
  await page.getByRole("button", { name: "Afficher le relevé" }).press("Enter")
  await expect(table.getByText("Dessert · r1")).toBeVisible()
  await expect(edit).toHaveCount(0)
  await page.getByRole("button", { name: "Comparer au menu actuel" }).press("Enter")
  await expect(page.getByRole("heading", { name: "Comparaison avec le relevé actuel" })).toBeVisible()
  await expect(page.getByText(/r1 → r2/)).toBeVisible()
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Exporter CSV" }).press("Enter"),
  ])
  expect(download.suggestedFilename()).toBe("matrice-allergenes.csv")
  const csv = await readFile(await download.path(), "utf8")
  expect(csv).toContain(`"Brioche au beurre","Dessert","1","${past}","${past}"`)
  expect(csv.split("\r\n")[0].split(",").slice(8)).toEqual(EU_ALLERGEN_CATEGORIES.map(key => `"${EU_ALLERGEN_LABELS_FR[key]}"`))
  expect(unhandled).toEqual([])
})

test("distinguishes two lots and signs a traceable label revision with its version", async ({ page }) => {
  let signed = false
  const superseding = {
    ...revision, id: "revision-2", number: 2, signedAt: undefined, status: "DRAFT", supersedesId: revision.id,
    reason: "Relu sur l’étiquette du lot.",
  }
  const affected: Affected = {
    labelRevision: { ...revision, scanId: scan.id },
    affectedDishRevisions: [{ id: dish.dishRevisionId, number: 2, status: "REVIEW_REQUIRED", dishId: dish.dishId, dish: { name: dish.dishName }, ingredients: [{ ingredientName: "Brioche" }] }],
  }
  const { unhandled } = await mockApi(page, {
    [`GET ${allergen}/establishments`]: json([establishment]),
    [`GET ${allergen}/suppliers`]: json([deliveryLine.delivery.supplier]),
    [`GET ${allergen}/scans`]: (route, url) => route.fulfill({
      json: { items: [scan, otherScan].filter(item => !url.searchParams.has("lotCode") || item.deliveryLine.lotCode === url.searchParams.get("lotCode")), nextCursor: null },
    }),
    [`GET ${allergen}/scans/${scan.id}`]: route => route.fulfill({
      headers: { etag: signed ? '"3"' : '"2"' },
      json: { scan, evidence, currentRevision: { ...superseding, ...(signed && { status: "SIGNED", version: 3, signedAt: time }) } },
    }),
    [`GET ${allergen}/label-revisions/${superseding.id}/affected-dishes`]: json({
      labelRevision: { ...superseding, scanId: scan.id }, affectedDishRevisions: affected.affectedDishRevisions,
    }),
    [`GET ${allergen}/scans/${scan.id}/revisions`]: route => route.fulfill({ json: [
      { ...superseding, evidence, ...(signed && { status: "SIGNED", version: 3, signedAt: time }) },
      { ...revision, evidence },
    ] }),
    [`GET ${api}/assets/${scan.assetId}/view`]: route => route.fulfill({ path: photo, contentType: "image/svg+xml" }),
    [`POST ${allergen}/label-revisions/${superseding.id}/sign`]: async route => {
      expect(route.request().headers()["if-match"]).toBe('"2"')
      expect(route.request().postDataJSON()).toEqual({
        decisions: evidence.map(item => ({ evidenceId: item.id, decision: "CONFIRMED" })),
        dateDecision: "ACCEPTED",
      })
      signed = true
      await route.fulfill({ json: superseding })
    },
  })

  await page.goto(`${establishmentRoute}/history`)
  const firstLot = page.getByRole("link", { name: /lot BR-042/ })
  const secondLot = page.getByRole("link", { name: /lot BR-073/ })
  await expect(firstLot).toBeVisible()
  await expect(secondLot).toBeVisible()
  await page.getByLabel("Lot", { exact: true }).fill("BR-042")
  await page.getByRole("button", { name: "Filtrer" }).press("Enter")
  await expect(secondLot).toHaveCount(0)
  await firstLot.press("Enter")
  await expect(page.getByRole("heading", { name: "Brioche fournisseur", level: 1 })).toBeVisible()
  await expect(page.getByRole("img", { name: "Étiquette originale du lot BR-042" })).toBeVisible()
  await expect(page.getByText(scan.sha256, { exact: true })).toBeHidden()
  await page.getByText("Détails techniques", { exact: true }).press("Enter")
  await expect(page.getByText(scan.sha256, { exact: true })).toBeVisible()

  await page.getByLabel("Décision · lait").selectOption("CONFIRMED")
  await page.getByLabel("Décision · soja").selectOption("CONFIRMED")
  await page.getByLabel("Décision sur la date").selectOption("ACCEPTED")
  await page.getByRole("button", { name: "Signer la révision" }).press("Enter")
  await expect(page.getByText(/Révision 2 · Révision signée/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Signer la révision" })).toHaveCount(0)
  await expect(page.getByText(/Révision 1 · Révision signée/)).toBeVisible()
  await expect(page.getByRole("link", { name: "Brioche au beurre" })).toHaveAttribute("href", `${establishmentRoute}/menu`)
  await expect(page.getByText(/recette r2 · Révision à revoir/)).toBeVisible()
  expect(signed).toBe(true)
  expect(unhandled).toEqual([])
})
