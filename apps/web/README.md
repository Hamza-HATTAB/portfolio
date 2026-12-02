# GeoRadar FR — AI Search Visibility & Technical GEO Analyzer

GeoRadar FR audits how French brands appear in AI-generated answers and produces evidence-grounded Schema.org `JSON-LD` fixes using **NestJS 12**, **Next.js 16**, **LangGraph.js v1**, **Prisma 7**, and **BullMQ**.

## Architecture
- **Deterministic Core (`packages/contracts/src/georadar.ts`):**
  - `extractVisiblePageFacts()` parses `<title>`, `<meta name="description">`, `<h1>`, existing `JSON-LD`, and `robots.txt` AI crawler directives (`GPTBot`, `PerplexityBot`, `ClaudeBot`, `Google-Extended`).
  - `computeMentionMetrics()` counts brand mentions once per successful answer (`brand hits / successful responses`) and isolates `provider_error` failures separately.
  - `validateJsonLdProposal()` checks JSON syntax, `@context`, `@type`, `url`, and verifies that `name` / `description` are grounded in visible page facts.
- **Backend (`apps/api/src/modules/georadar/`):**
  - `POST /georadar/scans` (validated via `StandardSchemaValidationPipe` + allowlist + Redis daily cap).
  - `GeoRadarQueue` (BullMQ on-demand queue with `300s` `stalledInterval`/`guardInterval`/`drainDelay` for Upstash Free compatibility).
  - `GET /georadar/scans/:id/events` (`@Sse()` real-time progress stream).
  - `runJsonLdSuggestionGraph()` (`@langchain/langgraph` `StateGraph` with `recursionLimit: 10`).
- **Frontend (`apps/web/`):**
  - Next.js 16 App Router (`proxy.ts`), Tailwind v4 Swiss-Grid light tokens, Shadcn `dashboard-01` components.

## Local Run
```bash
docker compose up -d
pnpm dev:api   # http://localhost:3001/health
pnpm dev:web   # http://localhost:3000/dashboard
```
