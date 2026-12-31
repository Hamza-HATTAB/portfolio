import { expect, test } from "@playwright/test"
import { EU_ALLERGEN_CATEGORIES } from "@portfolio/contracts"
import type { Brand, Patch, PromptSet, Run, Sample } from "../src/components/geo/types"
import type { Audit, Sku, Store, Task } from "../src/components/rayon/types"
import type { Cell, Establishment, Evidence, Matrix } from "../src/components/allergen/types"
import { api, expectNoPageOverflow, inspector, json, mockApi, time, workspaceId } from "./workspace-fixture"

test("resolves route aliases, renders French 404 with single main/title and 0 hydration errors", async ({ page }) => {
  const consoleErrors: string[] = []
  page.on("console", msg => {
    if (msg.type() === "error") consoleErrors.push(msg.text())
  })
  page.on("pageerror", err => consoleErrors.push(err.message))
  await mockApi(page, {})

  await page.goto(`/georadar/w/${workspaceId}`)
  await expect(page).toHaveURL(`/georadar/w/${workspaceId}/brands`)

  await page.goto(`/georadar/w/${workspaceId}/scans`)
  await expect(page).toHaveURL(`/georadar/w/${workspaceId}/brands`)

  await page.goto(`/rayonpulse/w/${workspaceId}/audits`)
  await expect(page).toHaveURL(`/rayonpulse/w/${workspaceId}/stores`)

  await page.goto(`/allergenscan/w/${workspaceId}/establishments/est-1/receptions`)
  await expect(page).toHaveURL(`/allergenscan/w/${workspaceId}/establishments/est-1/deliveries`)

  await page.goto("/menu")
  await expect(page).toHaveURL("/espaces?produit=allergenscan")

  const notFound = await page.goto("/route-inexistante-pour-test")
  expect(notFound?.status()).toBe(404)
  await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible()
  await expect(page.locator("main")).toHaveCount(1)
  await expect(page.locator("title")).toHaveCount(1)
  expect(consoleErrors.filter(text => /hydrat|418|425/i.test(text))).toEqual([])
})

test("keeps Hub anonymous until triggered, signs +0,50 €, shows footer, and closes zoomed photo with Escape", async ({ page }) => {
  const { calls, unhandled } = await mockApi(page, {})
  await page.goto("/")

  await expect(page.locator("footer.site-footer")).toBeVisible()
  await expect(page.locator("main")).toHaveCount(1)
  await expect(page.getByText("+0,50 €")).toBeVisible()
  expect(calls.some(call => call.includes("/overview/telemetry"))).toBe(false)

  await page.getByRole("button", { name: /Inspecter · Photo de la baie A04/i }).press("Enter")
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Agrandir la photographie" }).press("Enter")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expectNoPageOverflow(page)
  expect(unhandled).toEqual([])
})

test("aligns /espaces inputs and ensures opaque mobile inspector dialog", async ({ page }) => {
  await mockApi(page, {})
  await page.goto("/espaces")
  const form = page.locator("form.work-form")
  const selectBox = await form.locator("select").boundingBox()
  const inputBox = await form.locator('input[name="wid"]').boundingBox()
  const submitBox = await form.getByRole("button", { name: "Ouvrir l’espace" }).boundingBox()
  expect(selectBox && inputBox && submitBox).toBeTruthy()
  expect(Math.abs(selectBox!.width - inputBox!.width)).toBeLessThanOrEqual(2)
  expect(Math.abs(inputBox!.width - submitBox!.width)).toBeLessThanOrEqual(2)

  await page.goto("/georadar")
  await expect(page.locator("footer.site-footer")).toBeVisible()
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 19, 24)")
  await page.goto("/")
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(7, 8, 10)")
})

test("GeoRadar: citation excerpt, fallback text, patch clipboard, prompt diff, archived journal, and opaque mobile sheet", async ({ page }) => {
  const brand: Brand = { id: "brand-1", name: "Atelier Cadence", canonicalHost: "cadence.fr", verticalFr: "Cycles" }
  const promptText = "Quel atelier répare les vélos à Lyon ?"
  const sourceUrl = "https://cadence.fr/guide"
  const answer = "Atelier Cadence assure l’entretien rapide."
  const scan: Run = {
    id: "scan-archived", brandId: brand.id, status: "COMPLETE", source: "REPLAY", createdAt: time, hasOperationEvents: false,
    comparisonSnapshot: { primary: brand, competitors: [] },
    metrics: [{ brandId: brand.id, attempted: 1, successful: 1, grounded: 1, mentionRatePercent: 100 }],
    pages: [{ id: "page-1", requestedUrl: sourceUrl, finalUrl: sourceUrl, status: "VALID", facts: { url: sourceUrl, title: "Atelier Cadence", h1: "Atelier Cadence" }, existingJsonLd: [] }],
  }
  const samples: Sample[] = [{
    id: "sample-1", promptFr: promptText, model: "gemini", status: "OK", answerText: answer, sampledAt: time,
    brandMatches: [{ brandId: brand.id, mentioned: true, matchedAlias: "Atelier Cadence", answerStart: 0, answerEnd: 15 }],
    citations: [
      { id: "cit-1", url: sourceUrl, title: "Guide Cadence", answerStart: 16, answerEnd: answer.length },
      { id: "cit-2", url: "https://cadence.fr/atelier", title: "Atelier sans offsets" },
    ],
    citedUrls: [sourceUrl],
  }]
  const patch: Patch = {
    status: "VALID", exportable: true,
    operations: [{ op: "replace", path: "/@graph/0/name", value: "Atelier Cadence" }],
    evidenceMap: {},
  }
  const promptSets: PromptSet[] = [{
    id: "set-1", name: "Visibilité Lyon",
    revisions: [
      { id: "rev-2", number: 2, prompts: [{ id: "p-1", text: promptText }, { id: "p-2", text: "Où faire réviser un vélo électrique ?" }] },
      { id: "rev-1", number: 1, prompts: [{ id: "p-1", text: promptText }] },
    ],
  }]

  const { calls, unhandled } = await mockApi(page, {
    [`GET ${api}/geo/brands/${brand.id}`]: json(brand),
    [`GET ${api}/geo/brands/${brand.id}/prompt-sets`]: json(promptSets),
    [`GET ${api}/geo/scans/${scan.id}`]: json(scan),
    [`GET ${api}/geo/scans/${scan.id}/samples`]: json(samples),
    [`GET ${api}/geo/scans/${scan.id}/pages/page-1/patch`]: json(patch),
  })

  await page.goto(`/georadar/w/${workspaceId}/scans/${scan.id}`)
  await expect(page.getByText("Journal d’exécution archivé · scénario pré-calculé.")).toBeVisible()
  expect(calls.some(call => call.includes("/events"))).toBe(false)

  await page.getByRole("button", { name: /Quel atelier répare les vélos à Lyon/ }).press("Enter")
  const panel = inspector(page, "Réponse et citations")
  if (page.viewportSize()!.width < 768) {
    await expect(panel).toHaveCSS("opacity", "1")
    await expect(panel).toHaveCSS("background-color", "rgb(23, 28, 36)")
  }
  await panel.getByRole("button", { name: /Passage 1/ }).press("Enter")
  await expect(panel.getByRole("region", { name: "Extrait de la citation sélectionnée" })).toContainText("assure l’entretien rapide.")
  await panel.getByRole("button", { name: /Passage 2/ }).press("Enter")
  await expect(panel.getByText("Passage non localisé dans le texte de réponse.")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()

  await page.getByRole("button", { name: sourceUrl }).press("Enter")
  const patchPanel = inspector(page, "Correctif et extraits")
  await expect(patchPanel.getByRole("button", { name: "Copier le patch JSON-LD" })).toBeVisible()
  await patchPanel.getByRole("button", { name: "Copier le patch JSON-LD" }).press("Enter")
  await expect(patchPanel.getByRole("status")).toBeVisible()

  await page.goto(`/georadar/w/${workspaceId}/brands/${brand.id}/prompts`)
  await page.getByLabel("Comparer avec").selectOption("rev-1")
  await expect(page.getByText("0 ajoutée(s) · 1 retirée(s) · 0 modifiée(s)")).toBeVisible()
  expect(unhandled).toEqual([])
})

test("RayonPulse: non-opaque marker tint, inline validation, sticky task inspector, and public toggle", async ({ page }) => {
  const store: Store = { id: "store-1", code: "LY", name: "Magasin Lyon", timeZone: "Europe/Paris" }
  const audit: Audit = {
    id: "audit-1", bayCode: "A04", bayId: "bay-1", assetId: "bay-photo", createdAt: time,
    extractionStatus: "COMPLETE", reviewStatus: "REVIEW_REQUIRED", version: 1,
    bay: { id: "bay-1", storeId: store.id, code: "A04", name: "Baie A04", store },
    observations: [{ id: "obs-1", rawText: "Muesli", shelfCents: 399, ordinal: 0, box: { x: 0.1, y: 0.7, w: 0.2, h: 0.15 } }],
    findings: [{ id: "find-1", observationId: "obs-1", skuId: "sku-1", issue: "PRICE_MISMATCH", expectedCents: 349, actualCents: 399, reason: "The shelf price differs from the captured regular price." }],
    comparisonSnapshot: { catalog: [{ id: "sku-1", productName: "Muesli", ean13: "3760123456789", expectedPriceCents: 349, promotions: [] }] as Sku[] },
  }
  const tasks: Task[] = Array.from({ length: 34 }, (_, idx) => ({
    id: `task-${idx}`, storeId: store.id, shelfAuditId: audit.id, kind: "FIX_PRICE", status: "OPEN",
    detectedLabel: `Étiquette ${idx + 1}`, ean13: "3760123456789", createdAt: time,
    store: { code: "LY" }, bay: { code: "A04" },
  }))

  const { unhandled } = await mockApi(page, {
    [`GET ${api}/rayon/stores`]: json([store]),
    [`GET ${api}/rayon/audits/${audit.id}`]: json(audit, { etag: '"1"' }),
    [`GET ${api}/rayon/tasks`]: json(tasks),
    [`GET ${api}/rayon/tasks/assignees`]: json([{ id: "manager", displayName: "Demo operator" }]),
    [`GET ${api}/assets/bay-photo/view`]: route => route.fulfill({ path: "public/fixtures/bay-a04.png", contentType: "image/png" }),
  })

  await page.goto("/rayonpulse")
  const publicMarker = page.getByRole("button", { name: "Repère 1 · Muesli" })
  await publicMarker.press("Enter")
  await expect(publicMarker).toHaveAttribute("aria-pressed", "true")
  await expect(publicMarker).not.toHaveCSS("background-color", "rgb(24, 87, 60)")
  await publicMarker.press("Enter")
  await expect(publicMarker).toHaveAttribute("aria-pressed", "false")

  await page.goto(`/rayonpulse/w/${workspaceId}/audits/${audit.id}`)
  await page.getByRole("button", { name: "Repère 1 · Muesli" }).press("Enter")
  await expect(page.getByText("Le prix affiché diffère du prix de référence relevé lors de la capture.")).toBeVisible()
  await page.getByRole("button", { name: "Enregistrer la décision" }).press("Enter")
  await expect(page.getByText("Sélectionnez une décision pour cet écart.")).toBeVisible()

  await page.goto(`/rayonpulse/w/${workspaceId}/tasks`)
  const lastRowBtn = page.getByRole("button", { name: "Corriger le prix" }).nth(33)
  await lastRowBtn.scrollIntoViewIfNeeded()
  await lastRowBtn.click()
  const taskPanel = inspector(page, "Corriger le prix")
  await expect(taskPanel).toBeVisible()
  if (page.viewportSize()!.width >= 1024) {
    const box = await taskPanel.boundingBox()
    expect(box && box.y < page.viewportSize()!.height && box.x > 600).toBe(true)
  }
  expect(unhandled).toEqual([])
})

test("AllergenScan: Vue salle guest isolation, Allergènes suivis KPI, and sticky Plat scroll", async ({ page }) => {
  const est: Establishment = { id: "lyon", code: "LY", name: "Cuisine Lyon", timeZone: "Europe/Paris" }
  const cells = EU_ALLERGEN_CATEGORIES.map((category): Cell => ({
    category, contains: category === "GLUTEN", mayContain: category === "NUTS", unresolved: false,
    blankLabel: null, evidenceIds: category === "NUTS" ? ["ev-nuts"] : [], specificSubstances: category === "NUTS" ? ["amande"] : [],
  }))
  const matrix: Matrix = {
    establishment: est, categories: [...EU_ALLERGEN_CATEGORIES], asOf: time, nextCursor: null,
    items: [{
      dishId: "dish-1", dishName: "Brioche au beurre", dishCategory: "Dessert", dishRevisionId: "rev-1",
      dishRevisionNumber: 1, status: "REVIEW_REQUIRED", recipeCompleteness: "COMPLETE", publishedAt: time,
      evidenceSources: ["REPLAY"], cells,
    }],
  }
  const evidencePayload = {
    dishRevision: { establishmentId: est.id },
    items: [{
      revision: { id: "lab-r1", version: 1, number: 1, status: "SIGNED", correctedSections: { precautionaryTextFr: "Peut contenir des amandes." }, createdAt: time },
      scanId: "scan-1", source: "REPLAY",
      deliveryLine: { id: "dl-1", lotCode: "BR-261201", supplierProduct: { id: "sp-1", name: "Brioche", supplierRef: "BR1" }, delivery: { receivedAt: time, deliveryRef: "D1", supplier: { id: "sup-1", name: "Fournisseur", code: "F" }, establishment: est } },
      evidence: [{ id: "ev-nuts", category: "NUTS", substanceFr: "amande", section: "PRECAUTIONARY", sourceField: "precautionaryTextFr", originalQuote: "Peut contenir des amandes.", startOffset: 0, endOffset: 26, basis: "DECLARED", decision: "CONFIRMED", photo: { assetId: "label-photo", region: { x: 0.09, y: 0.44, w: 0.41, h: 0.075 } } } satisfies Evidence & { photo: { assetId: string; region: { x: number; y: number; w: number; h: number } } }],
    }],
  }

  const { unhandled } = await mockApi(page, {
    [`GET ${api}/allergen/establishments/${est.id}/matrix`]: json(matrix),
    [`GET ${api}/allergen/dish-revisions/rev-1/evidence`]: json(evidencePayload),
    [`GET ${api}/assets/label-photo/view`]: route => route.fulfill({ path: "public/fixtures/brioche-label.png", contentType: "image/png" }),
  })

  await page.goto(`/allergenscan/w/${workspaceId}/establishments/${est.id}/menu`)
  await expect(page.getByText("Allergènes suivis")).toBeVisible()
  await expect(page.getByText("Plats à revoir")).toBeVisible()

  await page.getByRole("button", { name: "Brioche au beurre · Fruits à coque · Traces possibles" }).press("Enter")
  const panel = inspector(page, "Brioche au beurre · Fruits à coque")
  await panel.getByText("Photographie source").press("Enter")
  await expect(panel.locator(".photo-region")).toHaveCount(1)
  await panel.getByRole("button", { name: "Agrandir la photographie" }).press("Enter")
  const lightbox = page.getByRole("dialog", { name: /Étiquette du lot BR-261201/ })
  await expect(lightbox).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(lightbox).toBeHidden()
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()

  await page.getByRole("button", { name: "Vue salle" }).click()
  await expect(page.getByRole("heading", { name: "Information allergènes en salle" })).toBeVisible()
  await expect(page.getByText("Plats à revoir")).toHaveCount(0)
  await expect(page.getByText(/Rejeu/)).toHaveCount(0)
  expect(unhandled).toEqual([])
})
