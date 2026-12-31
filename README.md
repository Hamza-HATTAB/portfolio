# Full-Stack Operations Suite

Three French-language verification applications built on a shared **Next.js 16 + NestJS + PostgreSQL + Redis/BullMQ** architecture with resumable Server-Sent Events (SSE), optimistic concurrency, and React Native (Expo) mobile clients.

**Live Interactive Demo:** [https://portfolio-seven-pi-58unne0xnm.vercel.app/](https://portfolio-seven-pi-58unne0xnm.vercel.app/)

---

## Products & Core Workflows

1. **GeoRadar FR** — AI Search Visibility & Citation Auditing
   - Measures brand mention rates across sampled prompts, inspects highlighted passage citations, tracks multi-series SVG cohort trends, and exports validated JSON-LD patches & Markdown reports.
2. **RayonPulse AI** — Retail Shelf Price Auditing & Store Tasks
   - Inspects bay photographs with interactive bounding boxes and zoomed label crops, flags price/promo discrepancies (`+0,50 €` / `-0,60 €`), locks human reviews via `ETag` / `If-Match`, and exports corrective store tasks (CSV/JSON).
3. **AllergenScan FR** — EU-14 Allergen Matrix & Supplier Lot Traceability
   - Traces dishes back to supplier delivery lots (`BR-261201`, `BR-261202`), French label highlights, transcription diffs, SHA-256 photo digests, and a sticky 14-category EU allergen matrix (Internal / Customer Room views + CSV export).

---

## Architecture

```text
Next.js 16 (Vercel) ──► /v1/* Same-Origin Proxy ──► NestJS 12 API (Railway)
                                                           │
Expo Mobile Apps ──────────────────────────────────────────┤
                                                           ▼
                                               PostgreSQL 16 + Prisma
                                               (Operations + Outbox + Audit)
                                                           │
                                                           ▼
                                               Redis 7 + BullMQ Worker
                                               (SSE Stream + Last-Event-ID)
```

### Engineering Decisions & Guarantees
- **Transactional Outbox + Idempotency:** API admission records the operation, spend reservation, and `OutboxEvent` in one Postgres transaction (`x4-concurrency-sse.e2e-spec.ts` exercises 50 concurrent requests across two API instances).
- **Resumable SSE Progress:** Worker events persist ordered sequence numbers; clients reconnect via `Last-Event-ID` with bounded HTTP polling fallback (`use-operation-events.ts`).
- **Optimistic Concurrency:** Human shelf reviews require strong `ETag` / `If-Match` version matching (`HTTP 412` on stale updates).
- **Deterministic Hosted Demo Mode:** Public demos run with `DEMO_MODE=fixture` and `ALLOW_HOSTED_DEMO=true` so evaluators exercise the real Postgres, Outbox, Redis/BullMQ, and SSE pipeline without paid AI provider keys. Live providers (`Gemini`, `Groq`, `Mistral`) remain server-side behind budget reservations.

---

## Monorepo Structure

```text
apps/
├── api/                 # NestJS 12, Prisma 7, BullMQ worker, SSE & RBAC guards
├── web/                 # Next.js 16 App Router, SVG charts, Playwright E2E
├── rayonpulse-mobile/   # Expo SDK 58 retail capture client + offline queue tests
└── allergenscan-mobile/ # Expo SDK 58 label capture client + signing rules
packages/
├── contracts/           # Shared TypeScript contracts & Zod schemas
└── mobile/              # Shared mobile API & storage client
```

---

## Local Setup & Verification

```bash
pnpm install --frozen-lockfile
docker compose up -d
pnpm build:contracts && pnpm db:generate && pnpm db:migrate
pnpm demo:seed

# Run servers
pnpm dev:api
pnpm dev:web
```

### Test Suites
- **Web Playwright UI (`18` tests across `390px`, `768px`, `1440px`):** `pnpm test:ui`
- **API & Worker E2E (`21` tests including 50x concurrency + SSE):** `pnpm test:e2e`
- **Mobile Offline & Sync Unit Tests (`10` tests):** `pnpm test:mobile`
