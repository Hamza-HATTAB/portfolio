import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { expect, test } from "@playwright/test"
import type { Audit, Bay, Finding, Observation, Store, Task } from "../src/components/rayon/types"
import { api, expectFocusRing, expectNoPageOverflow, inspector, json, mockApi, time, workspaceId } from "./workspace-fixture"

const store = { id: "lyon", code: "LY", name: "Magasin Lyon", timeZone: "Europe/Paris" } satisfies Store
const bay = { id: "confiserie", code: "A04", name: "Baie confiserie", storeId: store.id, store } satisfies Bay
const observation = {
  id: "tag-1", ordinal: 0, rawText: "Muesli", shelfCents: 399, ean13: "2900400000014",
  box: { x: 0.1, y: 0.7, w: 0.2, h: 0.1805555556 },
} satisfies Observation
const finding = {
  id: "price-1", observationId: observation.id, issue: "PRICE_MISMATCH", actualCents: 399, expectedCents: 349,
  reason: "Le prix affiché dépasse le prix du magasin.",
} satisfies Finding
const audit = {
  id: "audit-1", assetId: "photo-a04", bayCode: bay.code, bayId: bay.id, bay, createdAt: time, capturedAt: time,
  version: 1, coverage: "PARTIAL", extractionStatus: "COMPLETE", reviewStatus: "REVIEW_REQUIRED",
  observations: [observation], findings: [finding],
} satisfies Audit
const task = {
  id: "task-1", shelfAuditId: audit.id, kind: "FIX_PRICE", status: "OPEN", ean13: observation.ean13,
  detectedLabel: observation.rawText, storeId: store.id, bayId: bay.id, store, bay,
  expectedPriceCents: 349, shelfPriceCents: 399, createdAt: time,
} satisfies Task
const photoFixture = resolve(__dirname, "../public/fixtures/bay-a04.png")


test("captures a bay, reviews the photographed discrepancy, and resolves and exports its task", async ({ page }) => {
  const upload = await readFile(photoFixture)
  const path = `${api}/rayon`
  const auditPath = `${path}/audits/${audit.id}`
  let version = 1
  let reviewed = false
  let currentTask: Task = task
  const { unhandled } = await mockApi(page, {
    [`GET ${path}/stores`]: json([store]),
    [`GET ${path}/stores/${store.id}/bays`]: json([bay]),
    [`GET ${path}/audits`]: json([]),
    [`POST ${api}/assets`]: async route => {
      expect(route.request().postDataJSON()).toEqual({ product: "rayon", mime: "image/png", byteLength: upload.length })
      await route.fulfill({ status: 201, json: { id: audit.assetId } })
    },
    [`PUT ${api}/assets/${audit.assetId}/content`]: async route => {
      expect(route.request().postDataBuffer()).toEqual(upload)
      await route.fulfill({ json: { id: audit.assetId } })
    },
    [`POST ${path}/bays/${bay.id}/audits`]: async route => {
      expect(route.request().headers()["idempotency-key"]).toBeTruthy()
      expect(route.request().postDataJSON()).toEqual({ assetId: audit.assetId, capturedAt: expect.any(String), coverage: "PARTIAL" })
      await route.fulfill({ status: 202, json: { id: audit.id } })
    },
    [`GET ${api}/assets/${audit.assetId}/view`]: route => route.fulfill({ path: photoFixture, contentType: "image/png" }),
    [`GET ${auditPath}`]: route => route.fulfill({
      headers: { etag: `"${version}"` },
      json: {
        ...audit, version, reviewStatus: reviewed ? "REVIEWED" : "REVIEW_REQUIRED",
        findings: [{ ...finding, decision: reviewed ? "CONFIRMED" : null }],
      },
    }),
    [`POST ${auditPath}/reviews`]: async route => {
      const request = route.request()
      expect(request.headers()["if-match"]).toBe(`"${version}"`)
      expect(request.headers()["idempotency-key"]).toBeTruthy()
      expect(request.postDataJSON()).toEqual({
        decisions: [{ findingId: finding.id, outcome: "CONFIRMED", action: "FIX_PRICE", reason: "Prix vérifié en rayon." }],
      })
      version++
      if (version === 2) {
        await route.fulfill({ status: 412, json: { message: "Version remplacée" } })
        return
      }
      reviewed = true
      await route.fulfill({ json: { version } })
    },
    [`GET ${path}/tasks`]: route => route.fulfill({ json: reviewed ? [currentTask] : [] }),
    [`GET ${path}/tasks/assignees`]: json([{ id: "manager", displayName: "Responsable" }]),
    [`PATCH ${path}/tasks/${task.id}`]: async route => {
      if (currentTask.status === "OPEN") {
        expect(route.request().postDataJSON()).toEqual({ status: "ASSIGNED", assigneeId: "manager" })
        currentTask = { ...currentTask, status: "ASSIGNED", assigneeId: "manager", assignee: { displayName: "Responsable" } }
        await route.fulfill({ json: currentTask })
        return
      }
      expect(currentTask.status).toBe("ASSIGNED")
      expect(route.request().postDataJSON()).toEqual({ status: "DONE", resolution: "Étiquette remplacée." })
      currentTask = { ...currentTask, status: "DONE", resolution: "Étiquette remplacée.", resolvedAt: time }
      await route.fulfill({ json: currentTask })
    },
    [`GET ${path}/tasks/export`]: (route, url) => {
      expect(url.searchParams.get("format")).toBe("csv")
      return route.fulfill({
        contentType: "text/csv", body: `storeCode,bayCode,auditId,taskId,kind,status\nLY,A04,${audit.id},${currentTask.id},FIX_PRICE,${currentTask.status}\n`,
      })
    },
  })

  await page.goto(`/rayonpulse/w/${workspaceId}/stores`)
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(244, 246, 242)")
  await page.keyboard.press("Tab")
  await expectFocusRing(page.getByRole("link", { name: "Aller au contenu" }))
  await page.getByRole("link", { name: /Magasin Lyon/ }).press("Enter")
  await page.getByRole("link", { name: /Baie confiserie/ }).press("Enter")
  await page.getByLabel("Téléverser une photo").setInputFiles({ name: "baie.png", mimeType: "image/png", buffer: upload })
  await expect(page.getByRole("img", { name: "Aperçu de la photo à envoyer" })).toBeVisible()
  await page.getByRole("button", { name: "Lancer l’audit" }).press("Enter")
  await expect(page.getByRole("heading", { name: "Audit · Baie A04" })).toBeVisible()

  const photoTag = page.getByRole("button", { name: "Repère 1 · Muesli" })
  await photoTag.press("Enter")
  await expect(page).toHaveURL(/etiquette=tag-1/)
  await expect(page.getByRole("img", { name: "Agrandissement : Muesli" })).toBeVisible()
  await expect(page.getByText("Prix attendu lors de la capture")).toBeVisible()
  await page.getByRole("button", { name: "Agrandir la photographie" }).press("Enter")
  await expect(page.getByRole("button", { name: "Revenir au cadrage initial" })).toHaveAttribute("aria-pressed", "true")
  await expectNoPageOverflow(page)
  await page.getByRole("button", { name: "Revenir au cadrage initial" }).press("Enter")
  await expect(page.getByText(/3,49\s*€/)).toBeVisible()
  await expectNoPageOverflow(page)

  const finalize = page.getByRole("button", { name: "Finaliser la revue" })
  await expect(finalize).toBeDisabled()
  async function recordDecision() {
    await page.getByLabel("Décision pour cet écart").selectOption("CONFIRMED")
    await page.getByLabel("Commentaire").fill("Prix vérifié en rayon.")
    await page.getByRole("button", { name: "Enregistrer la décision" }).press("Enter")
    await finalize.press("Enter")
  }
  await recordDecision()
  await expect(page.getByRole("alert").filter({ hasText: "Cette version a changé." })).toBeVisible()
  await page.getByRole("button", { name: "Recharger l’audit" }).press("Enter")
  await expect(finalize).toBeDisabled()
  await recordDecision()
  const reviewedStatus = page.getByText("Revue terminée", { exact: true })
  await expect(reviewedStatus).toBeVisible()
  await expect(reviewedStatus.locator("svg[aria-hidden=true]")).toHaveCount(1)

  await page.getByRole("link", { name: "File de tâches" }).press("Enter")
  const taskButton = page.getByRole("button", { name: "Corriger le prix" })
  await taskButton.press("Enter")
  const taskPanel = inspector(page, "Corriger le prix")
  await expect(taskPanel.getByRole("link", { name: "Voir l’audit source" })).toHaveAttribute("href", new RegExp(`audits/${audit.id}$`))
  await expect(taskPanel.getByLabel("Résolution")).toHaveCount(0)
  await taskPanel.getByRole("button", { name: "Me l’attribuer" }).press("Enter")
  await expect(taskPanel.getByLabel("Résolution")).toBeVisible()
  await taskPanel.getByLabel("Résolution").fill("Étiquette remplacée.")
  await taskPanel.getByRole("button", { name: "Mettre à jour la tâche" }).press("Enter")
  await expect(taskPanel.getByText("Étiquette remplacée.")).toBeVisible()
  await taskPanel.getByRole("button", { name: "Fermer le panneau" }).press("Enter")
  await expect(taskPanel).toBeHidden()
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Exporter CSV" }).press("Enter"),
  ])
  expect(download.suggestedFilename()).toBe("rayon-tasks.csv")
  expect(await readFile(await download.path(), "utf8")).toContain("audit-1,task-1,FIX_PRICE,DONE")
  expect(unhandled).toEqual([])
})
