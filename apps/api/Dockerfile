FROM node:24-slim AS base
RUN corepack enable && corepack prepare pnpm@11.5.2 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/api/package.json ./apps/api/
RUN pnpm install --frozen-lockfile --filter @portfolio/contracts --filter api

COPY packages/contracts ./packages/contracts
COPY apps/api ./apps/api
RUN pnpm --filter @portfolio/contracts build \
  && pnpm --filter api prisma:generate \
  && pnpm --filter api build

ENV NODE_ENV=production
EXPOSE 3001
CMD ["sh", "-c", "pnpm --filter api prisma:migrate && node apps/api/dist/src/main.js"]
