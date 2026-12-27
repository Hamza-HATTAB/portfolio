import { NextRequest, NextResponse } from "next/server"

const api = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001").replace(/\/+$/, "")
const bearerCookie = "portfolio_web_access"
const productAreas = ["geo", "rayon", "allergen", "assets", "operations", "demo", "overview"]
const safeSegment = /^[a-zA-Z0-9_.-]{1,200}$/
const responseHeaders = ["content-type", "content-disposition", "etag", "retry-after", "x-request-id", "x-evidence-sha256", "x-evidence-sources"]

function failure(status: number, message: string) {
  return NextResponse.json({ message }, { status, headers: { "Cache-Control": "no-store" } })
}

function workspaceCookie(response: NextResponse, value: string, request: NextRequest, maxAge: number) {
  response.cookies.set(bearerCookie, value, {
    path: "/v1/workspaces", httpOnly: true, sameSite: "strict",
    secure: request.nextUrl.protocol === "https:", maxAge,
  })
  return response
}

async function relay(request: NextRequest, { params }: { params: Promise<{ parts: string[] }> }) {
  const { parts } = await params
  const { method } = request
  const write = method !== "GET"
  const origin = request.headers.get("origin")
  if (write && ((origin && origin !== request.nextUrl.origin) || request.headers.get("sec-fetch-site") === "cross-site")) {
    return failure(403, "Origine de la requête refusée.")
  }
  try {
    if (parts.join("/") === "auth/workspace-session" && method === "POST") {
      const { workspaceId, area, token } = await request.json().catch(() => ({}))
      const list = { geo: "brands", rayon: "stores", allergen: "establishments" } as const
      if (typeof workspaceId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(workspaceId)
        || typeof area !== "string" || !Object.hasOwn(list, area)
        || typeof token !== "string" || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token.length > 3800) {
        return failure(400, "Vérifiez l’espace et le jeton d’accès.")
      }
      const check = await fetch(`${api}/v1/workspaces/${workspaceId}/${area}/${list[area as keyof typeof list]}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", redirect: "error",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
      })
      await check.body?.cancel()
      if (!check.ok) return failure(check.status, "L’accès à cet espace a été refusé.")
      return workspaceCookie(NextResponse.json({ workspaceId }, { headers: { "Cache-Control": "no-store" } }), token, request, 3600)
    }

    const demo = method === "POST" && ["auth/dev-session", "auth/dev-session/operator"].includes(parts.join("/"))
    const workspace = parts[0] === "workspaces" && ((method === "GET" && parts.length === 3 && parts[2] === "me")
      || (parts.length >= 4 && productAreas.includes(parts[2])))
      && parts.every(part => safeSegment.test(part) && part !== "." && part !== "..")
    if (!demo && !workspace) return failure(404, "Ressource introuvable.")

    const headers = new Headers()
    for (const name of ["accept", "content-type", "if-match", "idempotency-key", "last-event-id", "origin"]) {
      const value = request.headers.get(name)
      if (value) headers.set(name, value)
    }
    if (workspace) {
      const token = request.cookies.get(bearerCookie)?.value
      const demoToken = request.cookies.get("portfolio_dev_session")?.value
      if (token) headers.set("Authorization", `Bearer ${token}`)
      else if (demoToken && /^[\w.-]+$/.test(demoToken)) headers.set("Cookie", `portfolio_dev_session=${demoToken}`)
    }
    const binary = ["image/jpeg", "image/png", "image/webp", "application/octet-stream"].includes(headers.get("content-type") ?? "")
    const limit = binary ? 10 * 1024 * 1024 : 100 * 1024
    const contentLength = Number(request.headers.get("content-length") ?? 0)
    if (contentLength > limit) return failure(413, "Le fichier ou la requête dépasse la taille autorisée.")
    const init: RequestInit & { duplex?: "half" } = { method, headers, cache: "no-store", redirect: "error", signal: request.signal }
    if (write && request.body) {
      let received = 0
      init.duplex = "half"
      init.body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength
          if (received > limit) controller.error(new Error("Request body exceeds upload limit"))
          else controller.enqueue(chunk)
        },
      }))
      if (contentLength) headers.set("Content-Length", String(contentLength))
    }
    const upstream = await fetch(`${api}/v1/${parts.join("/")}${request.nextUrl.search}`, init)
    const outgoing = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" })
    for (const name of responseHeaders) {
      const value = upstream.headers.get(name)
      if (value) outgoing.set(name, value)
    }
    if (demo) for (const cookie of upstream.headers.getSetCookie()) outgoing.append("Set-Cookie", cookie)
    const response = new NextResponse(upstream.body, { status: upstream.status, headers: outgoing })
    return demo && upstream.ok ? workspaceCookie(response, "", request, 0) : response
  } catch {
    return failure(502, "Le service est momentanément indisponible.")
  }
}

export { relay as GET, relay as POST, relay as PUT, relay as PATCH, relay as DELETE }
