CREATE TYPE "ShelfExecutionSource" AS ENUM ('LEGACY_UNKNOWN', 'LIVE', 'REPLAY', 'FALLBACK');
ALTER TABLE "ShelfAudit" ADD COLUMN "source" "ShelfExecutionSource" NOT NULL DEFAULT 'LEGACY_UNKNOWN';
ALTER TABLE "ShelfAudit" ADD COLUMN "failureCode" TEXT;
CREATE INDEX "DishRevision_workspaceId_id_idx" ON "DishRevision"("workspaceId", "id");
CREATE INDEX "AllergenEvidence_workspaceId_revisionId_category_idx" ON "AllergenEvidence"("workspaceId", "revisionId", "category");
CREATE INDEX "OutboxEvent_workspace_pending_created_idx" ON "OutboxEvent"("workspaceId", "createdAt") WHERE "sentAt" IS NULL;
