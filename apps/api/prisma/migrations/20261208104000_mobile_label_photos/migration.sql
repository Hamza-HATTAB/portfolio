ALTER TABLE "AllergenScan" ADD COLUMN "photos" JSONB;
CREATE INDEX "Delivery_workspaceId_receivedAt_id_idx" ON "Delivery"("workspaceId", "receivedAt", "id");
