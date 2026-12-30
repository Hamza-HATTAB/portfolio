FROM node:24-bookworm-slim AS base
WORKDIR /app

FROM base AS workspace
RUN corepack enable \
  && apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/api/package.json ./apps/api/

# Build this target to run the explicit release command: pnpm --filter api prisma:migrate
FROM workspace AS build
RUN pnpm --filter api... install --frozen-lockfile
COPY packages/contracts/tsconfig.json ./packages/contracts/
COPY packages/contracts/src ./packages/contracts/src
COPY apps/api/nest-cli.json apps/api/prisma.config.ts apps/api/tsconfig.json ./apps/api/
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/src ./apps/api/src
COPY apps/api/fixtures ./apps/api/fixtures
RUN pnpm build:contracts \
  && pnpm --filter api prisma:generate \
  && pnpm build:api

FROM workspace AS production-deps
RUN pnpm --filter api... install --prod --frozen-lockfile

FROM build AS migration
WORKDIR /app/apps/api
COPY apps/api/scripts/release-db.cjs ./scripts/release-db.cjs
USER node
CMD ["sh", "-c", "pnpm prisma:migrate && node scripts/release-db.cjs"]

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=production-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=production-deps /app/packages/contracts/node_modules ./packages/contracts/node_modules
COPY --from=production-deps /app/apps/api/package.json ./apps/api/package.json
COPY --from=production-deps /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/apps/api/dist/src ./apps/api/dist/src
COPY --from=build /app/apps/api/fixtures ./apps/api/fixtures
WORKDIR /app/apps/api
RUN install -d -m 0700 -o node -g node var/evidence
USER node

FROM runtime AS worker
CMD ["node", "dist/src/worker.js"]

FROM runtime AS api
EXPOSE 3001
CMD ["node", "dist/src/main.js"]
