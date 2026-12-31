import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"
import { computeMentionMetrics } from "@portfolio/contracts"
import type { Brand, Patch, PromptSet, Run, Sample, Series } from "../src/components/geo/types"
import { api, expectFocusRing, expectNoPageOverflow, inspector, json, mockApi, time, workspaceId } from "./workspace-fixture"

const cadence = {
  id: "cadence", name: "Atelier Cadence", canonicalHost: "cadence.example", homeUrl: "https://cadence.example/",
  aliases: ["Cadence"], verticalFr: "Vélos urbains",
} satisfies Brand
const rival = { ...cadence, id: "sillage", name: "Cycles Sillage", canonicalHost: "sillage.example", homeUrl: "https://sillage.example/", aliases: ["Sillage"] }
const brand = { ...cadence, competitors: [{ competitorBrandId: rival.id, competitorBrand: rival }] }
const prompt = "Quel atelier répare les vélos urbains à Lyon ?"
const source = "https://cadence.example/reparations"
const sample = {
  id: "answer-1", promptFr: prompt, status: "OK", answerText: "Atelier Cadence répare les vélos à Lyon.",
  sampledAt: time, model: "modèle de test", costMicroEur: "4000", groundingStatus: "GROUNDED",
  citations: [{ id: "citation-1", title: "Guide de réparation", url: source, answerStart: 16, answerEnd: 33 }],
  citedUrls: [source],
  brandMatches: [{ brandId: brand.id, mentioned: true, matchedAlias: brand.name, answerStart: 0, answerEnd: brand.name.length }],
} satisfies Sample
const failedSample = { ...sample, status: "UNAVAILABLE", answerText: undefined, citations: [], citedUrls: [], brandMatches: [], costMicroEur: null }
const hits = computeMentionMetrics([{ status: "OK", brandMentioned: true, citedUrls: [source] }])
const failed = computeMentionMetrics([{ status: "UNAVAILABLE", brandMentioned: false, citedUrls: [] }])
const prompts = [{
  id: "reparations", name: "Réparations",
  revisions: [
    { id: "revision-2", number: 2, prompts: [{ id: "prompt-2", text: prompt }] },
    { id: "revision-1", number: 1, prompts: [{ id: "prompt-1", text: "Où réparer son vélo à Lyon ?" }] },
  ],
}] satisfies PromptSet[]
const comparisonSnapshot = { primary: cadence, competitors: [rival], requestedModel: sample.model }
const existingMarkup = { "@graph": [{ "@type": "WebPage", name: "Réparation de vélos" }] }
const sourcePage = { id: "repairs", requestedUrl: source, fetchStatus: "OK", existingJsonLd: existingMarkup, facts: { h1: "Atelier Cadence à Lyon" } }
const older = {
  id: "scan-1", brandId: brand.id, createdAt: time, status: "COMPLETE", source: "LIVE", comparisonSnapshot,
  metrics: [{ ...hits, brandId: brand.id }], pages: [sourcePage, { ...sourcePage, id: "guide", requestedUrl: `${source}/guide` }],
} satisfies Run
const outage = {
  ...older, id: "scan-2", createdAt: "2026-10-02T10:00:00.000Z", status: "FAILED", failureCode: "PROVIDER_UNAVAILABLE",
  metrics: [{ ...failed, brandId: brand.id }], pages: [],
}
const series = {
  promptRevisionId: "revision-2",
  comparisonSnapshot,
  points: [older, outage].map(run => ({ scanId: run.id, createdAt: run.createdAt, status: run.status, metrics: run.metrics })),
} satisfies Series
const operation = { op: "replace", path: "/@graph/0/name", value: sourcePage.facts.h1 }
const patch = {
  status: "VALID", exportable: true, operations: [{ ...operation, evidenceIds: ["heading"] }],
  evidenceMap: { heading: { id: "heading", field: "name", source: "h1", value: sourcePage.facts.h1 } },
} satisfies Patch

test("opens a workspace, follows trend evidence, and exports a grounded patch", async ({ page }) => {
  const path = `${api}/geo`
  const brandPath = `${path}/brands/${brand.id}`
  const scanPath = `${path}/scans/${older.id}`
  const { calls, unhandled } = await mockApi(page, {
    "POST /v1/auth/workspace-session": async route => {
      expect(route.request().postDataJSON()).toEqual({ workspaceId, area: "geo", token: "fixture.header.signature" })
      await route.fulfill({ json: { workspaceId } })
    },
    [`GET ${path}/brands`]: json([cadence, rival]),
    [`GET ${brandPath}`]: json(brand),
    [`GET ${brandPath}/prompt-sets`]: json(prompts),
    [`GET ${brandPath}/scans`]: json([outage, older]),
    [`GET ${brandPath}/trends`]: (route, url) => json({
      series: url.searchParams.get("promptRevisionId") === "revision-1" ? [] : [series],
    })(route, url),
    [`GET ${path}/scans/${outage.id}/samples`]: json([failedSample]),
    [`GET ${scanPath}`]: json(older),
    [`GET ${scanPath}/samples`]: json([sample]),
    [`GET ${scanPath}/pages/repairs/patch`]: json(patch),
    [`GET ${scanPath}/pages/guide/patch`]: json({ status: "NEEDS_REVIEW", exportable: false }),
  })

  await page.clock.install()
  await page.goto("/georadar")
  await page.keyboard.press("Tab")
  await expectFocusRing(page.getByRole("link", { name: "Aller au contenu" }))
  await page.keyboard.press("Enter")
  await expect(page.getByRole("main")).toBeFocused()
  await expect(page.getByRole("link", { name: /Communiqué de la Ville de Lyon/ })).toHaveAttribute("href", /lyon\.fr/)
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 19, 24)")
  await page.clock.runFor(31_000)
  expect(calls).toEqual([])

  await page.getByRole("link", { name: "Ouvrir GeoRadar" }).press("Enter")
  await page.getByLabel("Identifiant de l’espace").fill(workspaceId)
  await page.getByLabel("Jeton d’accès (si nécessaire)").fill("fixture.header.signature")
  await page.getByRole("button", { name: "Ouvrir l’espace" }).press("Enter")
  await page.getByRole("link", { name: /Atelier Cadence/ }).press("Enter")
  await expect(page.getByRole("heading", { level: 1, name: brand.name })).toBeVisible()
  await expect(page.getByText(/Concurrents · Cycles Sillage/)).toBeVisible()
  await expect(page.getByRole("combobox", { name: "Marque", exact: true }).getByRole("option", { name: rival.name })).toHaveCount(1)

  const revision = page.getByRole("combobox", { name: "Révision", exact: true })
  await revision.selectOption("revision-1")
  await expect(page.getByText("Aucune série disponible pour cette révision.")).toBeVisible()
  await revision.selectOption("revision-2")
  const trend = page.getByRole("region", { name: "Tendance des mentions" })
  await expect(trend.getByText("Aucune réponse exploitable")).toBeVisible()
  await expect(trend.getByText("0 / 1", { exact: true })).toBeVisible()
  await trend.locator("#point-scan-1").press("Enter")
  await expect(page).toHaveURL(/point=scan-1/)
  await expect(trend.getByRole("definition").filter({ hasText: "100 %" })).toBeVisible()
  await expectNoPageOverflow(page)
  await trend.getByRole("link", { name: "Ouvrir les réponses" }).press("Enter")

  const answer = page.getByRole("button", { name: /Quel atelier répare les vélos urbains à Lyon/ })
  await answer.press("Enter")
  const answerPanel = inspector(page, "Réponse et citations")
  await expect(answerPanel.getByRole("heading", { name: prompt })).toBeVisible()
  await expect(answerPanel.locator("mark")).toHaveText(brand.name)
  await answerPanel.getByRole("button", { name: "Passage 1" }).press("Enter")
  await expect(answerPanel.getByRole("link", { name: "Guide de réparation" })).toHaveAttribute("href", source)
  await expect(answerPanel.locator("mark")).toHaveCount(2)
  await page.reload()
  await expect(answerPanel.locator("mark")).toHaveCount(2)
  await page.keyboard.press("Escape")
  await expect(answerPanel).toBeHidden()

  await page.getByRole("button", { name: source, exact: true }).press("Enter")
  const patchPanel = inspector(page, "Correctif et extraits")
  await patchPanel.getByRole("button", { name: "Remplacer /@graph/0/name" }).press("Enter")
  await expect(patchPanel.locator("mark")).toHaveText(sourcePage.facts.h1)
  await expect(patchPanel.getByText(/− "Réparation de vélos"/)).toBeVisible()
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    patchPanel.getByRole("button", { name: "Exporter le patch JSON" }).press("Enter"),
  ])
  expect(download.suggestedFilename()).toBe("patch-jsonld.json")
  expect(JSON.parse(await readFile(await download.path(), "utf8"))).toEqual([operation])
  await patchPanel.getByRole("button", { name: "Fermer le panneau" }).press("Enter")
  await expect(patchPanel).toBeHidden()
  await page.getByRole("button", { name: `${source}/guide`, exact: true }).click()
  await expect(patchPanel.getByText("À vérifier", { exact: true })).toBeVisible()
  await expect(patchPanel.getByRole("button", { name: "Exporter le patch JSON" })).toHaveCount(0)
  expect(unhandled).toEqual([])
})
