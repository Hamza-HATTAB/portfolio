BEGIN;

-- Preserve prototype rows without promoting their unauthenticated reviews to signed labels.
ALTER TABLE "AllergenScan" RENAME TO "LegacyAllergenScan";
ALTER TABLE "LegacyAllergenScan" RENAME CONSTRAINT "AllergenScan_pkey" TO "LegacyAllergenScan_pkey";
ALTER TABLE "LegacyAllergenScan" RENAME CONSTRAINT "AllergenScan_workspaceId_fkey" TO "LegacyAllergenScan_workspaceId_fkey";
ALTER INDEX "AllergenScan_workspaceId_idx" RENAME TO "LegacyAllergenScan_workspaceId_idx";
ALTER TABLE "MenuDish" RENAME TO "LegacyMenuDish";
ALTER TABLE "LegacyMenuDish" RENAME CONSTRAINT "MenuDish_pkey" TO "LegacyMenuDish_pkey";
ALTER TABLE "LegacyMenuDish" RENAME CONSTRAINT "MenuDish_workspaceId_fkey" TO "LegacyMenuDish_workspaceId_fkey";
ALTER INDEX "MenuDish_workspaceId_idx" RENAME TO "LegacyMenuDish_workspaceId_idx";

-- CreateEnum
CREATE TYPE "LabelExtractionStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETE', 'FAILED');

-- CreateEnum
CREATE TYPE "LabelDateKind" AS ENUM ('DDM', 'DLC', 'UNREADABLE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "LabelDatePrecision" AS ENUM ('DAY', 'MONTH', 'YEAR', 'NONE');

-- CreateEnum
CREATE TYPE "LabelDateDecision" AS ENUM ('PENDING', 'ACCEPTED', 'UNRESOLVED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "LabelRevisionStatus" AS ENUM ('DRAFT', 'SIGNED');

-- CreateEnum
CREATE TYPE "AllergenCategory" AS ENUM ('GLUTEN', 'CRUSTACEANS', 'EGGS', 'FISH', 'PEANUTS', 'SOYBEANS', 'MILK', 'NUTS', 'CELERY', 'MUSTARD', 'SESAME', 'SULPHITES', 'LUPIN', 'MOLLUSCS');

-- CreateEnum
CREATE TYPE "LabelSection" AS ENUM ('INGREDIENT', 'PRECAUTIONARY', 'OTHER');

-- CreateEnum
CREATE TYPE "AllergenBasis" AS ENUM ('DECLARED_INGREDIENT', 'PRECAUTIONARY_STATEMENT', 'OTHER_TEXT', 'NEGATED', 'SULPHITE_THRESHOLD_DECLARED', 'SULPHITE_THRESHOLD_UNRESOLVED');

-- CreateEnum
CREATE TYPE "AllergenDecision" AS ENUM ('PENDING', 'CONFIRMED', 'DISMISSED', 'UNRESOLVED');

-- CreateEnum
CREATE TYPE "RecipeCompleteness" AS ENUM ('COMPLETE', 'PARTIAL');

-- CreateEnum
CREATE TYPE "DishRevisionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REVIEW_REQUIRED');

-- AlterTable
ALTER TABLE "OperationEvent" ADD COLUMN     "allergenScanId" TEXT;

-- CreateTable
CREATE TABLE "Establishment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Establishment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierProduct" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierRef" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "SupplierProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "deliveryRef" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "receivedById" TEXT NOT NULL,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryLine" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "supplierProductId" TEXT NOT NULL,
    "lotCode" TEXT NOT NULL,
    "quantity" DECIMAL(18,6),
    "unit" TEXT,

    CONSTRAINT "DeliveryLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AllergenScan" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "deliveryLineId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "extractionStatus" "LabelExtractionStatus" NOT NULL DEFAULT 'QUEUED',
    "rawSections" JSONB NOT NULL,
    "productName" TEXT,
    "dateWording" TEXT,
    "dateKind" "LabelDateKind" NOT NULL DEFAULT 'UNREADABLE',
    "datePrecision" "LabelDatePrecision" NOT NULL DEFAULT 'NONE',
    "dateValue" TEXT,
    "rulesetVersion" TEXT NOT NULL,
    "failureCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AllergenScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabelRevision" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "scanId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "LabelRevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "correctedSections" JSONB NOT NULL,
    "dateWording" TEXT,
    "dateKind" "LabelDateKind" NOT NULL,
    "datePrecision" "LabelDatePrecision" NOT NULL,
    "dateValue" TEXT,
    "dateDecision" "LabelDateDecision" NOT NULL DEFAULT 'PENDING',
    "dateReason" TEXT,
    "reason" TEXT,
    "signedById" TEXT,
    "signedAt" TIMESTAMP(3),
    "supersedesId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabelRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AllergenEvidence" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "category" "AllergenCategory" NOT NULL,
    "substanceFr" TEXT NOT NULL,
    "section" "LabelSection" NOT NULL,
    "sourceField" TEXT NOT NULL,
    "originalQuote" TEXT NOT NULL,
    "startOffset" INTEGER,
    "endOffset" INTEGER,
    "box" JSONB,
    "basis" "AllergenBasis" NOT NULL,
    "decision" "AllergenDecision" NOT NULL DEFAULT 'PENDING',
    "caveat" TEXT,
    "reason" TEXT,

    CONSTRAINT "AllergenEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuDish" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuDish_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DishRevision" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "dishId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "DishRevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "recipeCompleteness" "RecipeCompleteness" NOT NULL,
    "reviewedById" TEXT,
    "publishedAt" TIMESTAMP(3),
    "invalidatedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DishRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DishLabel" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "dishRevisionId" TEXT NOT NULL,
    "labelRevisionId" TEXT NOT NULL,
    "ingredientName" TEXT NOT NULL,

    CONSTRAINT "DishLabel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Establishment_id_workspaceId_key" ON "Establishment"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Establishment_workspaceId_code_key" ON "Establishment"("workspaceId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_id_workspaceId_key" ON "Supplier"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_workspaceId_code_key" ON "Supplier"("workspaceId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierProduct_id_supplierId_workspaceId_key" ON "SupplierProduct"("id", "supplierId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierProduct_workspaceId_supplierId_supplierRef_key" ON "SupplierProduct"("workspaceId", "supplierId", "supplierRef");

-- CreateIndex
CREATE INDEX "Delivery_workspaceId_supplierId_receivedAt_idx" ON "Delivery"("workspaceId", "supplierId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_id_supplierId_establishmentId_workspaceId_key" ON "Delivery"("id", "supplierId", "establishmentId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_workspace_establishment_supplier_ref_key" ON "Delivery"("workspaceId", "establishmentId", "supplierId", "deliveryRef");

-- CreateIndex
CREATE INDEX "DeliveryLine_workspaceId_supplierId_lotCode_idx" ON "DeliveryLine"("workspaceId", "supplierId", "lotCode");

-- CreateIndex
CREATE INDEX "DeliveryLine_deliveryId_idx" ON "DeliveryLine"("deliveryId");

-- CreateIndex
CREATE INDEX "DeliveryLine_supplierProductId_idx" ON "DeliveryLine"("supplierProductId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryLine_id_establishmentId_workspaceId_key" ON "DeliveryLine"("id", "establishmentId", "workspaceId");

-- CreateIndex
CREATE INDEX "AllergenScan_workspaceId_id_idx" ON "AllergenScan"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "AllergenScan_workspaceId_establishmentId_extractionStatus_c_idx" ON "AllergenScan"("workspaceId", "establishmentId", "extractionStatus", "createdAt");

-- CreateIndex
CREATE INDEX "AllergenScan_deliveryLineId_idx" ON "AllergenScan"("deliveryLineId");

-- CreateIndex
CREATE INDEX "AllergenScan_assetId_idx" ON "AllergenScan"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "AllergenScan_id_workspaceId_key" ON "AllergenScan"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "AllergenScan_id_establishmentId_workspaceId_key" ON "AllergenScan"("id", "establishmentId", "workspaceId");

-- CreateIndex
CREATE INDEX "LabelRevision_workspaceId_scanId_status_number_idx" ON "LabelRevision"("workspaceId", "scanId", "status", "number");

-- CreateIndex
CREATE UNIQUE INDEX "LabelRevision_id_scanId_workspaceId_key" ON "LabelRevision"("id", "scanId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "LabelRevision_id_establishmentId_workspaceId_key" ON "LabelRevision"("id", "establishmentId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "LabelRevision_id_workspaceId_key" ON "LabelRevision"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "LabelRevision_workspaceId_scanId_number_key" ON "LabelRevision"("workspaceId", "scanId", "number");

-- CreateIndex
CREATE INDEX "AllergenEvidence_workspaceId_revisionId_idx" ON "AllergenEvidence"("workspaceId", "revisionId");

-- CreateIndex
CREATE INDEX "MenuDish_workspaceId_establishmentId_id_idx" ON "MenuDish"("workspaceId", "establishmentId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MenuDish_id_establishmentId_workspaceId_key" ON "MenuDish"("id", "establishmentId", "workspaceId");

-- CreateIndex
CREATE INDEX "DishRevision_workspaceId_dishId_publishedAt_idx" ON "DishRevision"("workspaceId", "dishId", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DishRevision_id_establishmentId_workspaceId_key" ON "DishRevision"("id", "establishmentId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "DishRevision_workspaceId_dishId_number_key" ON "DishRevision"("workspaceId", "dishId", "number");

-- CreateIndex
CREATE INDEX "DishLabel_workspaceId_labelRevisionId_idx" ON "DishLabel"("workspaceId", "labelRevisionId");

-- CreateIndex
CREATE UNIQUE INDEX "DishLabel_workspaceId_dishRevisionId_labelRevisionId_key" ON "DishLabel"("workspaceId", "dishRevisionId", "labelRevisionId");

-- AddForeignKey
ALTER TABLE "Establishment" ADD CONSTRAINT "Establishment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierProduct" ADD CONSTRAINT "SupplierProduct_supplierId_workspaceId_fkey" FOREIGN KEY ("supplierId", "workspaceId") REFERENCES "Supplier"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_establishmentId_workspaceId_fkey" FOREIGN KEY ("establishmentId", "workspaceId") REFERENCES "Establishment"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_supplierId_workspaceId_fkey" FOREIGN KEY ("supplierId", "workspaceId") REFERENCES "Supplier"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryLine" ADD CONSTRAINT "DeliveryLine_deliveryId_supplierId_establishmentId_workspa_fkey" FOREIGN KEY ("deliveryId", "supplierId", "establishmentId", "workspaceId") REFERENCES "Delivery"("id", "supplierId", "establishmentId", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryLine" ADD CONSTRAINT "DeliveryLine_supplierProductId_supplierId_workspaceId_fkey" FOREIGN KEY ("supplierProductId", "supplierId", "workspaceId") REFERENCES "SupplierProduct"("id", "supplierId", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllergenScan" ADD CONSTRAINT "AllergenScan_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllergenScan" ADD CONSTRAINT "AllergenScan_deliveryLineId_establishmentId_workspaceId_fkey" FOREIGN KEY ("deliveryLineId", "establishmentId", "workspaceId") REFERENCES "DeliveryLine"("id", "establishmentId", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllergenScan" ADD CONSTRAINT "AllergenScan_assetId_workspaceId_fkey" FOREIGN KEY ("assetId", "workspaceId") REFERENCES "EvidenceAsset"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabelRevision" ADD CONSTRAINT "LabelRevision_scanId_establishmentId_workspaceId_fkey" FOREIGN KEY ("scanId", "establishmentId", "workspaceId") REFERENCES "AllergenScan"("id", "establishmentId", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabelRevision" ADD CONSTRAINT "LabelRevision_signedById_fkey" FOREIGN KEY ("signedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabelRevision" ADD CONSTRAINT "LabelRevision_supersedesId_scanId_workspaceId_fkey" FOREIGN KEY ("supersedesId", "scanId", "workspaceId") REFERENCES "LabelRevision"("id", "scanId", "workspaceId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllergenEvidence" ADD CONSTRAINT "AllergenEvidence_revisionId_workspaceId_fkey" FOREIGN KEY ("revisionId", "workspaceId") REFERENCES "LabelRevision"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuDish" ADD CONSTRAINT "MenuDish_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuDish" ADD CONSTRAINT "MenuDish_establishmentId_workspaceId_fkey" FOREIGN KEY ("establishmentId", "workspaceId") REFERENCES "Establishment"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DishRevision" ADD CONSTRAINT "DishRevision_dishId_establishmentId_workspaceId_fkey" FOREIGN KEY ("dishId", "establishmentId", "workspaceId") REFERENCES "MenuDish"("id", "establishmentId", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DishRevision" ADD CONSTRAINT "DishRevision_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DishLabel" ADD CONSTRAINT "DishLabel_dishRevisionId_establishmentId_workspaceId_fkey" FOREIGN KEY ("dishRevisionId", "establishmentId", "workspaceId") REFERENCES "DishRevision"("id", "establishmentId", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DishLabel" ADD CONSTRAINT "DishLabel_labelRevisionId_establishmentId_workspaceId_fkey" FOREIGN KEY ("labelRevisionId", "establishmentId", "workspaceId") REFERENCES "LabelRevision"("id", "establishmentId", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperationEvent" ADD CONSTRAINT "OperationEvent_allergenScanId_workspaceId_fkey" FOREIGN KEY ("allergenScanId", "workspaceId") REFERENCES "AllergenScan"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Extend X2's polymorphic event subject without changing prior event rows.
ALTER TABLE "OperationEvent" DROP CONSTRAINT "OperationEvent_exactly_one_subject_check";
ALTER TABLE "OperationEvent" ADD CONSTRAINT "OperationEvent_exactly_one_subject_check" CHECK (
    num_nonnulls("scanRunId", "shelfAuditId", "allergenScanId") = 1
    AND coalesce("scanRunId", "shelfAuditId", "allergenScanId") = "operationId"
);

CREATE UNIQUE INDEX "LabelRevision_one_draft_per_scan" ON "LabelRevision"("workspaceId", "scanId")
    WHERE "status" = 'DRAFT';

ALTER TABLE "DeliveryLine" ADD CONSTRAINT "DeliveryLine_positive_quantity"
    CHECK ("quantity" IS NULL OR "quantity" > 0);
ALTER TABLE "AllergenScan" ADD CONSTRAINT "AllergenScan_date_check"
    CHECK (("dateKind" IN ('DDM', 'DLC') AND "dateValue" IS NOT NULL AND "datePrecision" <> 'NONE')
        OR ("dateKind" IN ('UNREADABLE', 'NOT_APPLICABLE') AND "dateValue" IS NULL AND "datePrecision" = 'NONE'));
ALTER TABLE "LabelRevision" ADD CONSTRAINT "LabelRevision_date_check"
    CHECK (("dateKind" IN ('DDM', 'DLC') AND "dateValue" IS NOT NULL AND "datePrecision" <> 'NONE')
        OR ("dateKind" IN ('UNREADABLE', 'NOT_APPLICABLE') AND "dateValue" IS NULL AND "datePrecision" = 'NONE')),
    ADD CONSTRAINT "LabelRevision_signature_check" CHECK (
        ("status" = 'DRAFT' AND "signedById" IS NULL AND "signedAt" IS NULL AND "dateDecision" = 'PENDING')
        OR ("status" = 'SIGNED' AND "signedById" IS NOT NULL AND "signedAt" IS NOT NULL AND "dateDecision" <> 'PENDING')
    );
ALTER TABLE "AllergenEvidence" ADD CONSTRAINT "AllergenEvidence_offset_check" CHECK (
    ("startOffset" IS NULL AND "endOffset" IS NULL)
    OR ("startOffset" IS NOT NULL AND "endOffset" IS NOT NULL AND "startOffset" >= 0 AND "endOffset" > "startOffset")
);
ALTER TABLE "DishRevision" ADD CONSTRAINT "DishRevision_publication_check" CHECK (
    ("status" = 'DRAFT' AND "reviewedById" IS NULL AND "publishedAt" IS NULL AND "invalidatedAt" IS NULL)
    OR ("status" IN ('PUBLISHED', 'REVIEW_REQUIRED') AND "reviewedById" IS NOT NULL
        AND "recipeCompleteness" = 'COMPLETE' AND "publishedAt" IS NOT NULL
        AND (("status" = 'PUBLISHED' AND "invalidatedAt" IS NULL)
            OR ("status" = 'REVIEW_REQUIRED' AND "invalidatedAt" IS NOT NULL AND "invalidatedAt" >= "publishedAt")))
);

CREATE FUNCTION protect_allergen_scan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (OLD."workspaceId", OLD."establishmentId", OLD."deliveryLineId", OLD."assetId", OLD."rulesetVersion", OLD."createdAt")
        IS DISTINCT FROM
        (NEW."workspaceId", NEW."establishmentId", NEW."deliveryLineId", NEW."assetId", NEW."rulesetVersion", NEW."createdAt")
        OR OLD."extractionStatus" IN ('COMPLETE', 'FAILED') THEN
        RAISE EXCEPTION 'Allergen scan capture and completed extraction are immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "AllergenScan_immutable_capture" BEFORE UPDATE ON "AllergenScan"
    FOR EACH ROW EXECUTE FUNCTION protect_allergen_scan();

CREATE FUNCTION protect_signed_label() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."status" = 'SIGNED' THEN
        RAISE EXCEPTION 'Signed label revisions are immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "LabelRevision_immutable_signature" BEFORE UPDATE ON "LabelRevision"
    FOR EACH ROW EXECUTE FUNCTION protect_signed_label();

CREATE FUNCTION protect_published_dish() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."publishedAt" IS NOT NULL AND NOT (
        OLD."status" = 'PUBLISHED' AND NEW."status" = 'REVIEW_REQUIRED'
        AND NEW."version" = OLD."version" + 1
        AND (to_jsonb(OLD) - ARRAY['status', 'invalidatedAt', 'version'])
            = (to_jsonb(NEW) - ARRAY['status', 'invalidatedAt', 'version'])
    ) THEN
        RAISE EXCEPTION 'Published dish recipes are immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "DishRevision_immutable_publication" BEFORE UPDATE ON "DishRevision"
    FOR EACH ROW EXECUTE FUNCTION protect_published_dish();

CREATE FUNCTION protect_label_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN
        PERFORM 1 FROM "LabelRevision" WHERE "id" = OLD."revisionId" AND "workspaceId" = OLD."workspaceId"
            AND "status" = 'SIGNED';
        IF FOUND THEN RAISE EXCEPTION 'Signed label evidence is immutable'; END IF;
    END IF;
    IF TG_OP <> 'DELETE' THEN
        PERFORM 1 FROM "LabelRevision" WHERE "id" = NEW."revisionId" AND "workspaceId" = NEW."workspaceId"
            AND "status" = 'SIGNED';
        IF FOUND THEN RAISE EXCEPTION 'Signed label evidence is immutable'; END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "AllergenEvidence_immutable_signature" BEFORE INSERT OR UPDATE OR DELETE ON "AllergenEvidence"
    FOR EACH ROW EXECUTE FUNCTION protect_label_evidence();

CREATE FUNCTION protect_dish_labels() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN
        PERFORM 1 FROM "DishRevision" WHERE "id" = OLD."dishRevisionId" AND "workspaceId" = OLD."workspaceId"
            AND "publishedAt" IS NOT NULL;
        IF FOUND THEN RAISE EXCEPTION 'Published dish ingredients are immutable'; END IF;
    END IF;
    IF TG_OP <> 'DELETE' THEN
        PERFORM 1 FROM "DishRevision" WHERE "id" = NEW."dishRevisionId" AND "workspaceId" = NEW."workspaceId"
            AND "publishedAt" IS NOT NULL;
        IF FOUND THEN RAISE EXCEPTION 'Published dish ingredients are immutable'; END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "DishLabel_immutable_publication" BEFORE INSERT OR UPDATE OR DELETE ON "DishLabel"
    FOR EACH ROW EXECUTE FUNCTION protect_dish_labels();

COMMIT;
