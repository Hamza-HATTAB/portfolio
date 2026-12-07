BEGIN;

-- CreateEnum
CREATE TYPE "GeoScanSource" AS ENUM ('LIVE', 'REPLAY', 'LEGACY_UNKNOWN');

-- CreateEnum
CREATE TYPE "GeoScanStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETE', 'PARTIAL', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GeoGroundingStatus" AS ENUM ('GROUNDED', 'UNGROUNDED', 'MISSING');

-- CreateEnum
CREATE TYPE "GeoFetchStatus" AS ENUM ('OK', 'NOT_FOUND', 'BLOCKED_SSRF', 'BLOCKED_ROBOTS', 'TIMEOUT', 'UNSUPPORTED_CONTENT', 'TOO_LARGE', 'REDIRECT_LIMIT', 'HTTP_ERROR', 'NETWORK_ERROR');

-- CreateEnum
CREATE TYPE "GeoAuditStatus" AS ENUM ('VALID', 'NO_CHANGE', 'NEEDS_REVIEW', 'FAILED');

-- DropForeignKey
ALTER TABLE "EngineMention" DROP CONSTRAINT "EngineMention_scanRunId_fkey";

-- DropForeignKey
ALTER TABLE "SiteAudit" DROP CONSTRAINT "SiteAudit_scanRunId_fkey";

-- DropIndex
DROP INDEX "SiteAudit_scanRunId_key";

-- AlterTable
ALTER TABLE "Brand" ADD COLUMN     "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "canonicalHost" TEXT,
ADD COLUMN     "homeUrl" TEXT;

-- AlterTable
ALTER TABLE "ScanRun" ADD COLUMN     "comparisonSnapshot" JSONB,
ADD COLUMN     "failureCode" TEXT,
ADD COLUMN     "finishedAt" TIMESTAMP(3),
ADD COLUMN     "promptRevisionId" TEXT,
ADD COLUMN     "source" "GeoScanSource" NOT NULL DEFAULT 'LEGACY_UNKNOWN',
ADD COLUMN     "startedAt" TIMESTAMP(3),
ALTER COLUMN "mentionRatePercent" DROP NOT NULL,
ALTER COLUMN "mentionRatePercent" DROP DEFAULT;

-- AlterTable
ALTER TABLE "EngineMention" ADD COLUMN     "answerText" TEXT,
ADD COLUMN     "costMicroEur" BIGINT,
ADD COLUMN     "errorCode" TEXT,
ADD COLUMN     "groundingStatus" "GeoGroundingStatus" NOT NULL DEFAULT 'MISSING',
ADD COLUMN     "inputTokens" INTEGER,
ADD COLUMN     "outputTokens" INTEGER,
ADD COLUMN     "priceVersion" TEXT,
ADD COLUMN     "promptId" TEXT,
ADD COLUMN     "promptText" TEXT,
ADD COLUMN     "requestedModel" TEXT,
ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "SiteAudit" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "errors" JSONB,
ADD COLUMN     "evidenceMap" JSONB,
ADD COLUMN     "graphVersion" TEXT,
ADD COLUMN     "inputHash" TEXT,
ADD COLUMN     "method" TEXT,
ADD COLUMN     "operations" JSONB,
ADD COLUMN     "pageSnapshotId" TEXT,
ADD COLUMN     "status" "GeoAuditStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
ADD COLUMN     "workspaceId" TEXT;

-- Only the X2 fixture job has reliable replay provenance.
UPDATE "ScanRun" s SET "source" = 'REPLAY'
WHERE EXISTS (
  SELECT 1 FROM "OutboxEvent" o WHERE o."workspaceId" = s."workspaceId"
    AND o."aggregateId" = s.id AND o.type = 'georadar.scan'
);

ALTER TABLE "ScanRun" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "ScanRun" ALTER COLUMN "status" TYPE "GeoScanStatus" USING (
  CASE
    WHEN "status" IN ('COMPLETE', 'COMPLETED') THEN 'COMPLETE'
    WHEN "status" = 'QUEUED' AND "source" = 'REPLAY' THEN 'QUEUED'
    WHEN "status" IN ('RUNNING', 'QUEUED', 'CANCELLED') THEN 'CANCELLED'
    WHEN "status" = 'PARTIAL' THEN 'PARTIAL'
    ELSE 'FAILED'
  END
)::"GeoScanStatus";
ALTER TABLE "ScanRun" ALTER COLUMN "status" SET DEFAULT 'QUEUED';
UPDATE "ScanRun" SET "failureCode" = 'LEGACY_INTERRUPTED'
WHERE "status" = 'CANCELLED';

-- Capture original scan identity before merging historical www/domain duplicates.
-- Keep unusable historical URLs on archived records so no live job starts from them.
UPDATE "Brand" SET "homeUrl" = regexp_replace(trim("domainUrl"), '^https?://', 'https://', 'i'),
  "canonicalHost" = lower(substring(trim("domainUrl") from '(?i)^https?://([a-z0-9.-]+)(?::443)?(?:[/?#]|$)'));
UPDATE "Brand" SET "canonicalHost" = regexp_replace(rtrim("canonicalHost", '.'), '^www[.]', '');
UPDATE "Brand"
SET "canonicalHost" = 'legacy-' || md5(id) || '.invalid', "archivedAt" = CURRENT_TIMESTAMP
WHERE "canonicalHost" IS NULL OR "canonicalHost" !~ '^[a-z0-9-]+([.][a-z0-9-]+)+$'
    OR "canonicalHost" LIKE '%.invalid';

UPDATE "ScanRun" s SET "comparisonSnapshot" = jsonb_build_object(
  'primary', jsonb_build_object('id', b.id, 'name', b.name, 'homeUrl', b."homeUrl",
    'canonicalHost', b."canonicalHost", 'verticalFr', b."verticalFr", 'aliases', to_jsonb(b.aliases)),
  'competitors', '[]'::jsonb
)
FROM "Brand" b WHERE b.id = s."brandId" AND b."workspaceId" = s."workspaceId";

CREATE TEMP TABLE "GeoBrandMerge" ON COMMIT DROP AS
SELECT id, "workspaceId", first_value(id) OVER (
  PARTITION BY "workspaceId", "canonicalHost" ORDER BY "createdAt", id
) AS "keptId" FROM "Brand";
UPDATE "Brand" b SET aliases = array(
  SELECT DISTINCT d.name FROM "GeoBrandMerge" m JOIN "Brand" d ON d.id = m.id
  WHERE m."keptId" = b.id AND d.name <> b.name ORDER BY d.name
) WHERE EXISTS (SELECT 1 FROM "GeoBrandMerge" m WHERE m."keptId" = b.id AND m.id <> b.id);
UPDATE "ScanRun" s SET "brandId" = m."keptId" FROM "GeoBrandMerge" m
WHERE s."brandId" = m.id AND s."workspaceId" = m."workspaceId" AND m.id <> m."keptId";
DELETE FROM "Brand" b USING "GeoBrandMerge" m WHERE b.id = m.id AND m.id <> m."keptId";
ALTER TABLE "Brand" ALTER COLUMN "canonicalHost" SET NOT NULL, ALTER COLUMN "homeUrl" SET NOT NULL;

UPDATE "EngineMention" e SET
  "workspaceId" = s."workspaceId", "promptText" = e."promptFr", "requestedModel" = e.model,
  "groundingStatus" = (CASE
    WHEN e.status <> 'ok' THEN 'MISSING'
    WHEN e."groundedSearch" THEN 'GROUNDED'
    ELSE 'UNGROUNDED'
  END)::"GeoGroundingStatus"
FROM "ScanRun" s WHERE s.id = e."scanRunId";
ALTER TABLE "EngineMention" ALTER COLUMN "workspaceId" SET NOT NULL;
UPDATE "ScanRun" s SET "mentionRatePercent" = NULL
WHERE NOT EXISTS (SELECT 1 FROM "EngineMention" e WHERE e."scanRunId" = s.id AND e.status = 'ok');

UPDATE "SiteAudit" a SET "workspaceId" = s."workspaceId"
FROM "ScanRun" s WHERE s.id = a."scanRunId";
ALTER TABLE "SiteAudit" ALTER COLUMN "workspaceId" SET NOT NULL;

-- CreateTable
CREATE TABLE "BrandCompetitor" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "competitorBrandId" TEXT NOT NULL,

    CONSTRAINT "BrandCompetitor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptSet" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromptSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptRevision" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "promptSetId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "prompts" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromptRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PageSnapshot" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "scanRunId" TEXT NOT NULL,
    "requestedUrl" TEXT NOT NULL,
    "finalUrl" TEXT,
    "httpStatus" INTEGER,
    "fetchStatus" "GeoFetchStatus" NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "contentSha256" TEXT,
    "robotsDecision" JSONB NOT NULL,
    "facts" JSONB NOT NULL,
    "existingJsonLd" JSONB NOT NULL,
    "parseIssues" JSONB NOT NULL,

    CONSTRAINT "PageSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SampleCitation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sampleId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT,
    "answerStart" INTEGER,
    "answerEnd" INTEGER,

    CONSTRAINT "SampleCitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SampleBrandMatch" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sampleId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "matchedAlias" TEXT,
    "answerStart" INTEGER,
    "answerEnd" INTEGER,
    "mentioned" BOOLEAN NOT NULL,

    CONSTRAINT "SampleBrandMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BrandCompetitor_workspaceId_competitorBrandId_idx" ON "BrandCompetitor"("workspaceId", "competitorBrandId");

-- CreateIndex
CREATE UNIQUE INDEX "BrandCompetitor_workspaceId_brandId_competitorBrandId_key" ON "BrandCompetitor"("workspaceId", "brandId", "competitorBrandId");

-- CreateIndex
CREATE INDEX "PromptSet_workspaceId_brandId_idx" ON "PromptSet"("workspaceId", "brandId");

-- CreateIndex
CREATE UNIQUE INDEX "PromptSet_id_workspaceId_key" ON "PromptSet"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "PromptRevision_id_workspaceId_key" ON "PromptRevision"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "PromptRevision_workspaceId_promptSetId_number_key" ON "PromptRevision"("workspaceId", "promptSetId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PageSnapshot_id_workspaceId_scanRunId_key" ON "PageSnapshot"("id", "workspaceId", "scanRunId");

-- CreateIndex
CREATE UNIQUE INDEX "PageSnapshot_workspaceId_scanRunId_requestedUrl_key" ON "PageSnapshot"("workspaceId", "scanRunId", "requestedUrl");

-- CreateIndex
CREATE UNIQUE INDEX "SampleCitation_workspaceId_sampleId_ordinal_key" ON "SampleCitation"("workspaceId", "sampleId", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "SampleBrandMatch_workspaceId_sampleId_brandId_key" ON "SampleBrandMatch"("workspaceId", "sampleId", "brandId");

-- CreateIndex
CREATE UNIQUE INDEX "Brand_workspaceId_canonicalHost_key" ON "Brand"("workspaceId", "canonicalHost");

-- CreateIndex
CREATE INDEX "ScanRun_workspaceId_brandId_createdAt_id_idx" ON "ScanRun"("workspaceId", "brandId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EngineMention_id_workspaceId_key" ON "EngineMention"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "EngineMention_durable_sample_key" ON "EngineMention"("workspaceId", "scanRunId", "promptId", "engine", "requestedModel");

-- CreateIndex
CREATE UNIQUE INDEX "SiteAudit_workspaceId_scanRunId_pageSnapshotId_key" ON "SiteAudit"("workspaceId", "scanRunId", "pageSnapshotId");

-- AddForeignKey
ALTER TABLE "BrandCompetitor" ADD CONSTRAINT "BrandCompetitor_brandId_workspaceId_fkey" FOREIGN KEY ("brandId", "workspaceId") REFERENCES "Brand"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandCompetitor" ADD CONSTRAINT "BrandCompetitor_competitorBrandId_workspaceId_fkey" FOREIGN KEY ("competitorBrandId", "workspaceId") REFERENCES "Brand"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromptSet" ADD CONSTRAINT "PromptSet_brandId_workspaceId_fkey" FOREIGN KEY ("brandId", "workspaceId") REFERENCES "Brand"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromptRevision" ADD CONSTRAINT "PromptRevision_promptSetId_workspaceId_fkey" FOREIGN KEY ("promptSetId", "workspaceId") REFERENCES "PromptSet"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScanRun" ADD CONSTRAINT "ScanRun_promptRevisionId_workspaceId_fkey" FOREIGN KEY ("promptRevisionId", "workspaceId") REFERENCES "PromptRevision"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PageSnapshot" ADD CONSTRAINT "PageSnapshot_scanRunId_workspaceId_fkey" FOREIGN KEY ("scanRunId", "workspaceId") REFERENCES "ScanRun"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineMention" ADD CONSTRAINT "EngineMention_scanRunId_workspaceId_fkey" FOREIGN KEY ("scanRunId", "workspaceId") REFERENCES "ScanRun"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SampleCitation" ADD CONSTRAINT "SampleCitation_sampleId_workspaceId_fkey" FOREIGN KEY ("sampleId", "workspaceId") REFERENCES "EngineMention"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SampleBrandMatch" ADD CONSTRAINT "SampleBrandMatch_sampleId_workspaceId_fkey" FOREIGN KEY ("sampleId", "workspaceId") REFERENCES "EngineMention"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SampleBrandMatch" ADD CONSTRAINT "SampleBrandMatch_brandId_workspaceId_fkey" FOREIGN KEY ("brandId", "workspaceId") REFERENCES "Brand"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAudit" ADD CONSTRAINT "SiteAudit_scanRunId_workspaceId_fkey" FOREIGN KEY ("scanRunId", "workspaceId") REFERENCES "ScanRun"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAudit" ADD CONSTRAINT "SiteAudit_pageSnapshotId_workspaceId_scanRunId_fkey" FOREIGN KEY ("pageSnapshotId", "workspaceId", "scanRunId") REFERENCES "PageSnapshot"("id", "workspaceId", "scanRunId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BrandCompetitor" ADD CONSTRAINT "BrandCompetitor_distinct_brands_check"
  CHECK ("brandId" <> "competitorBrandId");

-- Revisions are append-only. Referenced revisions are also protected by foreign keys.
CREATE FUNCTION "reject_prompt_revision_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'PromptRevision is immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "PromptRevision_immutable_update" BEFORE UPDATE ON "PromptRevision"
FOR EACH ROW EXECUTE FUNCTION "reject_prompt_revision_update"();

COMMIT;
