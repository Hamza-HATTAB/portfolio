BEGIN;

-- CreateEnum
CREATE TYPE "WorkspaceRole" AS ENUM ('OWNER', 'MANAGER', 'OPERATOR', 'REVIEWER', 'VIEWER');

-- CreateEnum
CREATE TYPE "EvidenceStatus" AS ENUM ('PENDING', 'READY');

-- CreateEnum
CREATE TYPE "AuditActorType" AS ENUM ('USER', 'API_KEY');

-- DropForeignKey
ALTER TABLE "ScanRun" DROP CONSTRAINT "ScanRun_brandId_fkey";

-- DropIndex
DROP INDEX "CatalogSku_ean13_key";

-- AlterTable
ALTER TABLE "ApiKey" ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "lastUsedAt" TIMESTAMP(3),
ADD COLUMN     "prefix" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMP(3),
ADD COLUMN     "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Existing keys remain attached to their tenants and receive no new scopes.
UPDATE "ApiKey" SET "prefix" = 'legacy' WHERE "prefix" IS NULL;
ALTER TABLE "ApiKey" ALTER COLUMN "prefix" SET NOT NULL;

-- AlterTable
ALTER TABLE "Brand" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "ScanRun" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "AllergenScan" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "MenuDish" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "CatalogSku" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "ShelfAudit" ADD COLUMN     "workspaceId" TEXT;

-- Preserve existing tenants and give unscoped demo records a workspace.
INSERT INTO "Tenant" ("id", "name")
VALUES ('legacy-demo', 'Legacy demo')
ON CONFLICT ("id") DO NOTHING;

UPDATE "Brand" SET "workspaceId" = 'legacy-demo' WHERE "workspaceId" IS NULL;
UPDATE "ScanRun" SET "workspaceId" = 'legacy-demo' WHERE "workspaceId" IS NULL;
UPDATE "AllergenScan" SET "workspaceId" = 'legacy-demo' WHERE "workspaceId" IS NULL;
UPDATE "MenuDish" SET "workspaceId" = 'legacy-demo' WHERE "workspaceId" IS NULL;
UPDATE "CatalogSku" SET "workspaceId" = 'legacy-demo' WHERE "workspaceId" IS NULL;
UPDATE "ShelfAudit" SET "workspaceId" = 'legacy-demo' WHERE "workspaceId" IS NULL;

ALTER TABLE "Brand" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ScanRun" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "AllergenScan" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "MenuDish" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "CatalogSku" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ShelfAudit" ALTER COLUMN "workspaceId" SET NOT NULL;

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "WorkspaceRole" NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceAsset" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "sha256" TEXT,
    "mime" TEXT,
    "byteLength" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "status" "EvidenceStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceRegion" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "w" DOUBLE PRECISION NOT NULL,
    "h" DOUBLE PRECISION NOT NULL,
    "kind" TEXT NOT NULL,

    CONSTRAINT "EvidenceRegion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "actorType" "AuditActorType" NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "entityVersion" INTEGER NOT NULL,
    "requestId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_issuer_subject_key" ON "User"("issuer", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_workspaceId_userId_key" ON "Membership"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceAsset_objectKey_key" ON "EvidenceAsset"("objectKey");

-- CreateIndex
CREATE INDEX "EvidenceAsset_workspaceId_idx" ON "EvidenceAsset"("workspaceId");

-- CreateIndex
CREATE INDEX "EvidenceRegion_assetId_idx" ON "EvidenceRegion"("assetId");

-- CreateIndex
CREATE INDEX "AuditEvent_workspaceId_occurredAt_idx" ON "AuditEvent"("workspaceId", "occurredAt");

-- CreateIndex
CREATE INDEX "Brand_workspaceId_idx" ON "Brand"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Brand_id_workspaceId_key" ON "Brand"("id", "workspaceId");

-- CreateIndex
CREATE INDEX "ScanRun_workspaceId_idx" ON "ScanRun"("workspaceId");

-- CreateIndex
CREATE INDEX "AllergenScan_workspaceId_idx" ON "AllergenScan"("workspaceId");

-- CreateIndex
CREATE INDEX "MenuDish_workspaceId_idx" ON "MenuDish"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogSku_workspaceId_ean13_key" ON "CatalogSku"("workspaceId", "ean13");

-- CreateIndex
CREATE INDEX "ShelfAudit_workspaceId_idx" ON "ShelfAudit"("workspaceId");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceAsset" ADD CONSTRAINT "EvidenceAsset_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceRegion" ADD CONSTRAINT "EvidenceRegion_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "EvidenceAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Brand" ADD CONSTRAINT "Brand_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScanRun" ADD CONSTRAINT "ScanRun_brandId_workspaceId_fkey" FOREIGN KEY ("brandId", "workspaceId") REFERENCES "Brand"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScanRun" ADD CONSTRAINT "ScanRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllergenScan" ADD CONSTRAINT "AllergenScan_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuDish" ADD CONSTRAINT "MenuDish_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogSku" ADD CONSTRAINT "CatalogSku_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfAudit" ADD CONSTRAINT "ShelfAudit_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
