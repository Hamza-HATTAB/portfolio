import { expect, type Locator, type Page, type Route } from "@playwright/test"

export const time = "2026-10-01T10:00:00.000Z"
export const workspaceId = "atelier"
export const api = `/v1/workspaces/${workspaceId}`

type Handler = (route: Route, url: URL) => Promise<void>

export async function mockApi(page: Page, handlers: Record<string, Handler>) {
  const calls: string[] = []
  const unhandled: string[] = []
  // The fixtures exercise client behavior without reaching a real store or model provider.
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }))
  await page.route("**/v1/**", async route => {
    const url = new URL(route.request().url())
    const key = `${route.request().method()} ${url.pathname}`
    calls.push(key)
    const handle = handlers[key]
    if (handle) return handle(route, url)
    if (key === `GET ${api}/me`) return route.fulfill({ json: {
      workspaceId, workspaceName: "Atelier", role: "MANAGER", userId: "manager", demo: false,
      capabilities: { manage: true, operate: true, review: true, sign: true, replay: false },
    } })
    if (key === `GET ${api}/overview/telemetry`) return route.fulfill({ json: {
      workerHeartbeat: null, pendingOutbox: 0, recentOperations: [], evidenceFiles: 0, auditEvents: 0,
    } })
    if (key === `GET ${api}/overview/spend`) return route.fulfill({ json: { buckets: [] } })

    unhandled.push(key)
    await route.fulfill({ status: 404, json: { message: "Requête absente du scénario." } })
  })
  return { calls, unhandled }
}

export function json(data: unknown, headers?: Record<string, string>): Handler {
  return route => route.fulfill({ json: data, headers })
}

export async function expectNoPageOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )).toBeLessThanOrEqual(1)
}

export function inspector(page: Page, name: string) {
  return page.getByRole(page.viewportSize()!.width < 768 ? "dialog" : "complementary", { name })
}

export async function expectFocusRing(locator: Locator) {
  await expect(locator).toBeFocused()
  await expect(locator).toHaveCSS("outline-style", "solid")
  await expect(locator).toHaveCSS("outline-width", "2px")
}
