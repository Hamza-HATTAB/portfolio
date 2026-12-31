import { expect, test } from "@playwright/test"
import { api, expectNoPageOverflow, json, mockApi, time, workspaceId } from "./workspace-fixture"

test("shows measured telemetry and starts a replay with its committed timeline", async ({ page }) => {
  const demo = "/v1/workspaces/legacy-demo"
  const scenarioPath = `${demo}/demo/scenarios`
  const scan = `${demo}/geo/scans/launched`
  let session = false
  let state = "QUEUED"
  const outsideRequests: string[] = []
  page.on("request", request => {
    const url = new URL(request.url())
    if (url.protocol.startsWith("http") && url.hostname !== "127.0.0.1") outsideRequests.push(url.href)
  })
  const telemetry = {
    checkedAt: time, workerHeartbeat: new Date(Date.parse(time) - 4000).toISOString(),
    pendingOutbox: 2, auditEvents: 8,
    spendBucket: { period: "2026-10", reservedMicroEur: "250", settledMicroEur: "500" },
    recentOperations: [{ operationId: "old", seq: 3, product: "geo", source: "REPLAY", type: "completed", createdAt: time }],
  }
  const { calls, unhandled } = await mockApi(page, {
    [`GET ${demo}/overview/telemetry`]: async route => {
      expect(session).toBe(true)
      await route.fulfill({ json: telemetry })
    },
    [`GET ${demo}/overview/spend`]: json({ product: "geo", buckets: [] }),
    [`GET ${demo}/me`]: json({
      workspaceId: "legacy-demo", workspaceName: "Démonstration locale", role: "MANAGER", userId: "demo", demo: true,
      capabilities: { manage: true, operate: true, review: true, sign: true, replay: true },
    }),
    "POST /v1/auth/dev-session": async route => {
      session = true
      await route.fulfill({ json: { workspaceId: "legacy-demo" } })
    },
    [`GET ${scenarioPath}`]: async route => {
      if (!session) return route.fulfill({ status: 401, json: { message: "Session requise" } })
      await route.fulfill({ json: { workerHeartbeat: time, scenarios: {
        geo: { brandId: "brand", scanId: "old" }, rayon: { bayId: "bay", auditId: "audit", capturedAt: time },
        allergen: { establishmentId: "kitchen", scanId: "label" },
      } } })
    },
    [`POST ${scenarioPath}/visibility`]: async route => {
      expect(route.request().headers()["idempotency-key"]).toBeTruthy()
      await route.fulfill({ status: 202, json: { id: "launched" } })
    },
    [`GET ${scan}`]: route => route.fulfill({ json: {
      id: "launched", brandId: "brand", status: state, source: "REPLAY", createdAt: time,
    } }),
    [`GET ${scan}/samples`]: json([]),
    [`GET ${scan}/events`]: async route => {
      state = "COMPLETE"
      const frame = (id: number, type: string) => `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify({ createdAt: time })}\n\n`
      await route.fulfill({ contentType: "text/event-stream", body: frame(1, "queued") + frame(2, "started") + frame(2, "started") + frame(3, "completed") })
    },
  })

  await page.goto("/")
  const architecture = page.getByRole("region", { name: "Télémétrie de l’architecture" })
  await expect(architecture.getByText("Aperçu de l’architecture", { exact: true })).toBeVisible()
  expect(calls).not.toContain(`GET ${demo}/overview/telemetry`)
  await architecture.getByRole("button", { name: "Activer les mesures de démonstration" }).click()
  await expect(architecture.getByText("actif", { exact: true })).toBeVisible()
  await expect(architecture.getByText("Événements à transmettre", { exact: true })).toBeVisible()
  await expect(architecture.getByText("< 0,01 €", { exact: true })).toBeVisible()
  await expect(architecture.locator('[data-source="REPLAY"]')).toHaveText("Démonstration")
  await expect(architecture.locator('[data-source="LIVE"]')).toHaveCount(0)
  await expectNoPageOverflow(page)

  await page.getByRole("link", { name: "Explorer la démonstration" }).click()
  await page.getByRole("button", { name: "Rejouer l’analyse Maison Valmont" }).click()
  await expect(page).toHaveURL(/\/georadar\/w\/legacy-demo\/scans\/launched$/)
  await expect(page.getByText("Analyse terminée", { exact: true })).toBeVisible()
  const timeline = page.getByRole("list", { name: "Étapes enregistrées" })
  await expect(timeline.getByRole("listitem")).toHaveCount(3)
  await expect(timeline.getByText("Prise en charge par le service de traitement")).toBeVisible()
  await expect(page.locator('[data-source="LIVE"]')).toHaveCount(0)
  await expectNoPageOverflow(page)
  expect(outsideRequests).toEqual([])
  expect(unhandled).toEqual([])
})

test("creates a store and bay from empty workspace drawers", async ({ page }) => {
  const stores = `${api}/rayon/stores`
  const store = { id: "lyon", code: "LY", name: "Lyon Centre", timeZone: "Europe/Paris" }
  const bay = { id: "a04", storeId: "lyon", code: "A04", name: "Épicerie" }
  let storeCreated = false
  let bayCreated = false
  const { unhandled } = await mockApi(page, {
    [`GET ${stores}`]: route => route.fulfill({ json: storeCreated ? [store] : [] }),
    [`POST ${stores}`]: async route => {
      expect(route.request().postDataJSON()).toEqual({ code: store.code, name: store.name, timeZone: store.timeZone })
      storeCreated = true
      await route.fulfill({ status: 201, json: store })
    },
    [`GET ${stores}/lyon/bays`]: route => route.fulfill({ json: bayCreated ? [bay] : [] }),
    [`POST ${stores}/lyon/bays`]: async route => {
      expect(route.request().postDataJSON()).toEqual({ code: bay.code, name: bay.name })
      bayCreated = true
      await route.fulfill({ status: 201, json: bay })
    },
  })
  await page.goto(`/rayonpulse/w/${workspaceId}/stores`)
  await page.getByRole("button", { name: "Ajouter un magasin" }).click()
  const storeDrawer = page.getByRole("dialog", { name: "Ajouter un magasin" })
  await storeDrawer.getByLabel("Nom", { exact: true }).fill(store.name)
  await storeDrawer.getByLabel("Code", { exact: true }).fill(store.code)
  await storeDrawer.getByRole("button", { name: "Enregistrer" }).click()
  await expect(page).toHaveURL(/\/stores\/lyon$/)
  await expect(storeDrawer).toBeHidden()
  await page.getByRole("button", { name: "Ajouter une baie" }).click()
  const bayDrawer = page.getByRole("dialog", { name: "Ajouter une baie" })
  await bayDrawer.getByLabel("Nom", { exact: true }).fill(bay.name)
  await bayDrawer.getByLabel("Code", { exact: true }).fill(bay.code)
  await bayDrawer.getByRole("button", { name: "Enregistrer" }).click()
  await expect(page.getByRole("link", { name: /Épicerie.*A04/ })).toBeVisible()
  await expectNoPageOverflow(page)
  expect(unhandled).toEqual([])
})
