BEGIN;

-- CreateEnum
CREATE TYPE "PromotionKind" AS ENUM ('UNCONDITIONAL', 'LOYALTY');

-- CreateEnum
CREATE TYPE "ShelfCoverage" AS ENUM ('FULL_BAY', 'PARTIAL');

-- CreateEnum
CREATE TYPE "ShelfExtractionStatus" AS ENUM ('LEGACY', 'QUEUED', 'RUNNING', 'COMPLETE', 'FAILED');

-- CreateEnum
CREATE TYPE "ShelfObservationSource" AS ENUM ('VISION', 'MANUAL');

-- CreateEnum
CREATE TYPE "ShelfFindingIssue" AS ENUM ('OK', 'PRICE_MISMATCH', 'PROMO_MISMATCH', 'NOT_OBSERVED', 'LOW_FACINGS', 'AMBIGUOUS_MATCH');

-- CreateEnum
CREATE TYPE "ShelfReviewOutcome" AS ENUM ('CONFIRMED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "RestockTaskKind" AS ENUM ('RESTOCK', 'CHECK_STOCK', 'FIX_PRICE', 'FIX_PROMO');

-- CreateEnum
CREATE TYPE "RestockTaskStatus" AS ENUM ('OPEN', 'ASSIGNED', 'DONE', 'DISMISSED');

-- DropForeignKey
ALTER TABLE "RestockTask" DROP CONSTRAINT "RestockTask_shelfAuditId_fkey";

-- DropForeignKey
ALTER TABLE "OperationEvent" DROP CONSTRAINT "OperationEvent_operationId_workspaceId_fkey";

-- DropIndex
DROP INDEX "ShelfAudit_workspaceId_idx";

-- AlterTable
ALTER TABLE "CatalogSku" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "packCount" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "packQuantity" DECIMAL(18,6),
ADD COLUMN     "packUnit" TEXT,
ALTER COLUMN "expectedPriceCents" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ShelfAudit" ADD COLUMN     "assetId" TEXT,
ADD COLUMN     "bayId" TEXT,
ADD COLUMN     "capturedAt" TIMESTAMP(3),
ADD COLUMN     "comparisonSnapshot" JSONB,
ADD COLUMN     "coverage" "ShelfCoverage" NOT NULL DEFAULT 'PARTIAL',
ADD COLUMN     "extractionStatus" "ShelfExtractionStatus" NOT NULL DEFAULT 'LEGACY',
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "RestockTask" ADD COLUMN     "assigneeId" TEXT,
ADD COLUMN     "bayId" TEXT,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "findingId" TEXT,
ADD COLUMN     "kind" "RestockTaskKind" NOT NULL DEFAULT 'CHECK_STOCK',
ADD COLUMN     "resolution" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "status" "RestockTaskStatus" NOT NULL DEFAULT 'OPEN',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "storeId" TEXT,
ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "OperationEvent" ADD COLUMN     "scanRunId" TEXT,
ADD COLUMN     "shelfAuditId" TEXT;

-- CreateTable
CREATE TABLE "Store" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bay" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BayAssortment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bayId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "minFacings" INTEGER NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),

    CONSTRAINT "BayAssortment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorePrice" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "baseCents" INTEGER NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),

    CONSTRAINT "StorePrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Promotion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "kind" "PromotionKind" NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "conditionText" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Promotion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShelfObservation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "rawText" TEXT NOT NULL,
    "ean13" TEXT,
    "packText" TEXT,
    "shelfCents" INTEGER,
    "promoText" TEXT,
    "facings" INTEGER,
    "box" JSONB,
    "confidence" DOUBLE PRECISION,
    "source" "ShelfObservationSource" NOT NULL,

    CONSTRAINT "ShelfObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShelfFinding" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "observationId" TEXT,
    "skuId" TEXT,
    "issue" "ShelfFindingIssue" NOT NULL,
    "expectedCents" INTEGER,
    "actualCents" INTEGER,
    "reason" TEXT NOT NULL,
    "decision" "ShelfReviewOutcome",
    "decisionReason" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "ShelfFinding_pkey" PRIMARY KEY ("id")
);

-- Preserve legacy audit labels and task rows without inferring historical prices or decisions.
WITH legacy_pack AS (
    SELECT "id", regexp_match(lower("productName"),
        '(^|[^[:alnum:]])(?:([1-9][0-9]{0,3})[[:space:]]*[x×][[:space:]]*)?([0-9]{1,12}(?:[.,][0-9]{1,6})?)[[:space:]]*(mg|kg|g|ml|cl|dl|l)[[:space:]]*$') AS parts
    FROM "CatalogSku"
)
UPDATE "CatalogSku" sku
SET "packQuantity" = COALESCE(NULLIF(replace(parts[3], ',', '.')::decimal, 0), 1),
    "packUnit" = CASE WHEN replace(parts[3], ',', '.')::decimal > 0 THEN parts[4] ELSE 'UNKNOWN' END,
    "packCount" = COALESCE(parts[2]::integer, 1)
FROM legacy_pack WHERE sku."id" = legacy_pack."id";
ALTER TABLE "CatalogSku" ALTER COLUMN "packQuantity" SET NOT NULL, ALTER COLUMN "packUnit" SET NOT NULL;

INSERT INTO "Store" ("id", "workspaceId", "code", "name", "timeZone", "archivedAt")
SELECT 'legacy-rayon-store', 'legacy-demo', 'LEGACY', 'Legacy demo', 'UTC', CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "ShelfAudit" WHERE "workspaceId" = 'legacy-demo');

INSERT INTO "Bay" ("id", "workspaceId", "storeId", "code", "name", "createdAt")
SELECT 'legacy-rayon-bay:' || "bayCode", 'legacy-demo', 'legacy-rayon-store',
       "bayCode", "bayCode", min("createdAt")
FROM "ShelfAudit" WHERE "workspaceId" = 'legacy-demo'
GROUP BY "bayCode";

UPDATE "ShelfAudit"
SET "updatedAt" = "createdAt",
    "bayId" = CASE WHEN "workspaceId" = 'legacy-demo' THEN 'legacy-rayon-bay:' || "bayCode" END;
ALTER TABLE "ShelfAudit" ALTER COLUMN "updatedAt" SET NOT NULL;

UPDATE "RestockTask" t
SET "workspaceId" = a."workspaceId", "createdAt" = a."createdAt", "bayId" = a."bayId",
    "storeId" = CASE WHEN a."bayId" IS NOT NULL THEN 'legacy-rayon-store' END,
    "kind" = CASE t."issueType"
        WHEN 'PRICE_MISMATCH' THEN 'FIX_PRICE'::"RestockTaskKind"
        WHEN 'PROMO_MISMATCH' THEN 'FIX_PROMO'::"RestockTaskKind"
        ELSE 'CHECK_STOCK'::"RestockTaskKind" END
FROM "ShelfAudit" a WHERE t."shelfAuditId" = a."id";
ALTER TABLE "RestockTask" ALTER COLUMN "workspaceId" SET NOT NULL;

UPDATE "OperationEvent" SET "scanRunId" = "operationId";

-- CreateIndex
CREATE UNIQUE INDEX "Store_id_workspaceId_key" ON "Store"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Store_workspaceId_code_key" ON "Store"("workspaceId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Bay_id_workspaceId_key" ON "Bay"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Bay_id_storeId_workspaceId_key" ON "Bay"("id", "storeId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Bay_workspaceId_storeId_code_key" ON "Bay"("workspaceId", "storeId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "BayAssortment_workspaceId_bayId_skuId_validFrom_key" ON "BayAssortment"("workspaceId", "bayId", "skuId", "validFrom");

-- CreateIndex
CREATE INDEX "StorePrice_workspaceId_storeId_skuId_validFrom_idx" ON "StorePrice"("workspaceId", "storeId", "skuId", "validFrom");

-- CreateIndex
CREATE INDEX "Promotion_workspaceId_storeId_skuId_startsAt_idx" ON "Promotion"("workspaceId", "storeId", "skuId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShelfObservation_id_auditId_workspaceId_key" ON "ShelfObservation"("id", "auditId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "ShelfObservation_workspaceId_auditId_ordinal_key" ON "ShelfObservation"("workspaceId", "auditId", "ordinal");

-- CreateIndex
CREATE INDEX "ShelfFinding_workspaceId_auditId_idx" ON "ShelfFinding"("workspaceId", "auditId");

-- CreateIndex
CREATE UNIQUE INDEX "ShelfFinding_id_auditId_workspaceId_key" ON "ShelfFinding"("id", "auditId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceAsset_id_workspaceId_key" ON "EvidenceAsset"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogSku_id_workspaceId_key" ON "CatalogSku"("id", "workspaceId");

-- CreateIndex
CREATE INDEX "ShelfAudit_workspaceId_createdAt_idx" ON "ShelfAudit"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "ShelfAudit_workspaceId_bayId_idx" ON "ShelfAudit"("workspaceId", "bayId");

-- CreateIndex
CREATE UNIQUE INDEX "ShelfAudit_id_workspaceId_key" ON "ShelfAudit"("id", "workspaceId");

-- CreateIndex
CREATE INDEX "RestockTask_workspaceId_status_createdAt_idx" ON "RestockTask"("workspaceId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RestockTask_workspaceId_findingId_kind_key" ON "RestockTask"("workspaceId", "findingId", "kind");

-- AddForeignKey
ALTER TABLE "Store" ADD CONSTRAINT "Store_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bay" ADD CONSTRAINT "Bay_storeId_workspaceId_fkey" FOREIGN KEY ("storeId", "workspaceId") REFERENCES "Store"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BayAssortment" ADD CONSTRAINT "BayAssortment_bayId_workspaceId_fkey" FOREIGN KEY ("bayId", "workspaceId") REFERENCES "Bay"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BayAssortment" ADD CONSTRAINT "BayAssortment_skuId_workspaceId_fkey" FOREIGN KEY ("skuId", "workspaceId") REFERENCES "CatalogSku"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorePrice" ADD CONSTRAINT "StorePrice_storeId_workspaceId_fkey" FOREIGN KEY ("storeId", "workspaceId") REFERENCES "Store"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorePrice" ADD CONSTRAINT "StorePrice_skuId_workspaceId_fkey" FOREIGN KEY ("skuId", "workspaceId") REFERENCES "CatalogSku"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Promotion" ADD CONSTRAINT "Promotion_storeId_workspaceId_fkey" FOREIGN KEY ("storeId", "workspaceId") REFERENCES "Store"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Promotion" ADD CONSTRAINT "Promotion_skuId_workspaceId_fkey" FOREIGN KEY ("skuId", "workspaceId") REFERENCES "CatalogSku"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfAudit" ADD CONSTRAINT "ShelfAudit_bayId_workspaceId_fkey" FOREIGN KEY ("bayId", "workspaceId") REFERENCES "Bay"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfAudit" ADD CONSTRAINT "ShelfAudit_assetId_workspaceId_fkey" FOREIGN KEY ("assetId", "workspaceId") REFERENCES "EvidenceAsset"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfAudit" ADD CONSTRAINT "ShelfAudit_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfObservation" ADD CONSTRAINT "ShelfObservation_auditId_workspaceId_fkey" FOREIGN KEY ("auditId", "workspaceId") REFERENCES "ShelfAudit"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfFinding" ADD CONSTRAINT "ShelfFinding_auditId_workspaceId_fkey" FOREIGN KEY ("auditId", "workspaceId") REFERENCES "ShelfAudit"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfFinding" ADD CONSTRAINT "ShelfFinding_observationId_auditId_workspaceId_fkey" FOREIGN KEY ("observationId", "auditId", "workspaceId") REFERENCES "ShelfObservation"("id", "auditId", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfFinding" ADD CONSTRAINT "ShelfFinding_skuId_workspaceId_fkey" FOREIGN KEY ("skuId", "workspaceId") REFERENCES "CatalogSku"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfFinding" ADD CONSTRAINT "ShelfFinding_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestockTask" ADD CONSTRAINT "RestockTask_shelfAuditId_workspaceId_fkey" FOREIGN KEY ("shelfAuditId", "workspaceId") REFERENCES "ShelfAudit"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestockTask" ADD CONSTRAINT "RestockTask_findingId_shelfAuditId_workspaceId_fkey" FOREIGN KEY ("findingId", "shelfAuditId", "workspaceId") REFERENCES "ShelfFinding"("id", "auditId", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestockTask" ADD CONSTRAINT "RestockTask_storeId_workspaceId_fkey" FOREIGN KEY ("storeId", "workspaceId") REFERENCES "Store"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestockTask" ADD CONSTRAINT "RestockTask_bayId_storeId_workspaceId_fkey" FOREIGN KEY ("bayId", "storeId", "workspaceId") REFERENCES "Bay"("id", "storeId", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestockTask" ADD CONSTRAINT "RestockTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperationEvent" ADD CONSTRAINT "OperationEvent_scanRunId_workspaceId_fkey" FOREIGN KEY ("scanRunId", "workspaceId") REFERENCES "ScanRun"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperationEvent" ADD CONSTRAINT "OperationEvent_shelfAuditId_workspaceId_fkey" FOREIGN KEY ("shelfAuditId", "workspaceId") REFERENCES "ShelfAudit"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Half-open intervals allow adjacent records. PostgreSQL enforces these under concurrent writes.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "CatalogSku" ADD CONSTRAINT "CatalogSku_pack_check"
    CHECK ("packQuantity" > 0 AND "packCount" > 0);
ALTER TABLE "BayAssortment" ADD CONSTRAINT "BayAssortment_validity_check"
    CHECK ("minFacings" > 0 AND ("validTo" IS NULL OR "validFrom" < "validTo")),
    ADD CONSTRAINT "BayAssortment_no_overlap" EXCLUDE USING gist
    ("workspaceId" WITH =, "bayId" WITH =, "skuId" WITH =, tsrange("validFrom", "validTo", '[)') WITH &&);
ALTER TABLE "StorePrice" ADD CONSTRAINT "StorePrice_validity_check"
    CHECK ("baseCents" > 0 AND ("validTo" IS NULL OR "validFrom" < "validTo")),
    ADD CONSTRAINT "StorePrice_no_overlap" EXCLUDE USING gist
    ("workspaceId" WITH =, "storeId" WITH =, "skuId" WITH =, tsrange("validFrom", "validTo", '[)') WITH &&);
ALTER TABLE "Promotion" ADD CONSTRAINT "Promotion_validity_check"
    CHECK ("priceCents" > 0 AND "startsAt" < "endsAt");
ALTER TABLE "OperationEvent" ADD CONSTRAINT "OperationEvent_exactly_one_subject_check" CHECK (
    ("scanRunId" IS NOT NULL AND "scanRunId" = "operationId" AND "shelfAuditId" IS NULL)
    OR ("shelfAuditId" IS NOT NULL AND "shelfAuditId" = "operationId" AND "scanRunId" IS NULL)
);
ALTER TABLE "ShelfFinding" ADD CONSTRAINT "ShelfFinding_decision_actor_check" CHECK (
    ("decision" IS NULL AND "decidedById" IS NULL AND "decidedAt" IS NULL)
    OR ("decision" IS NOT NULL AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL)
);
ALTER TABLE "RestockTask" ADD CONSTRAINT "RestockTask_workflow_check" CHECK (
    "findingId" IS NULL OR (
        "storeId" IS NOT NULL AND "bayId" IS NOT NULL
        AND ("status" <> 'ASSIGNED' OR "assigneeId" IS NOT NULL)
        AND ("status" <> 'OPEN' OR "assigneeId" IS NULL)
        AND (("status" IN ('DONE','DISMISSED')) = ("resolvedAt" IS NOT NULL))
        AND (("status" IN ('DONE','DISMISSED')) = ("resolution" IS NOT NULL))
        AND ("status" <> 'DONE' OR "assigneeId" IS NOT NULL)
    )
);

CREATE FUNCTION "protect_shelf_snapshot"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (OLD."comparisonSnapshot", OLD."capturedAt", OLD."coverage", OLD."bayId", OLD."assetId", OLD."imageSha256")
       IS DISTINCT FROM
       (NEW."comparisonSnapshot", NEW."capturedAt", NEW."coverage", NEW."bayId", NEW."assetId", NEW."imageSha256") THEN
        RAISE EXCEPTION 'Shelf capture and comparison snapshot are immutable';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "ShelfAudit_immutable_capture" BEFORE UPDATE ON "ShelfAudit"
FOR EACH ROW WHEN (OLD."comparisonSnapshot" IS NOT NULL) EXECUTE FUNCTION "protect_shelf_snapshot"();

COMMIT;
