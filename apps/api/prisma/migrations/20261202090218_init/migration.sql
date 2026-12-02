-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "monthlyRequestCap" INTEGER NOT NULL DEFAULT 1000,
    "requestsUsed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiKey" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GatewayAuditLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "cacheHit" BOOLEAN NOT NULL,
    "piiMatchedTypes" TEXT[],
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GatewayAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Brand" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domainUrl" TEXT NOT NULL,
    "verticalFr" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Brand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScanRun" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "mentionRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScanRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EngineMention" (
    "id" TEXT NOT NULL,
    "scanRunId" TEXT NOT NULL,
    "promptFr" TEXT NOT NULL,
    "engine" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "groundedSearch" BOOLEAN NOT NULL DEFAULT false,
    "brandMentioned" BOOLEAN NOT NULL,
    "citedUrls" TEXT[],
    "status" TEXT NOT NULL,
    "sampledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EngineMention_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteAudit" (
    "id" TEXT NOT NULL,
    "scanRunId" TEXT NOT NULL,
    "hasJsonLd" BOOLEAN NOT NULL,
    "hasLlmsTxt" BOOLEAN NOT NULL,
    "patchSnippet" TEXT,

    CONSTRAINT "SiteAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AllergenScan" (
    "id" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "imageSha256" TEXT NOT NULL,
    "ingredientsTextFr" TEXT NOT NULL,
    "precautionaryTextFr" TEXT,
    "matchedAllergens" TEXT[],
    "dateType" TEXT NOT NULL,
    "expiryIsoDate" TEXT,
    "reviewStatus" TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED',
    "reviewerInitials" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AllergenScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogSku" (
    "id" TEXT NOT NULL,
    "ean13" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "expectedPriceCents" INTEGER NOT NULL,
    "promoPriceCents" INTEGER,
    "minFacings" INTEGER NOT NULL DEFAULT 2,

    CONSTRAINT "CatalogSku_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShelfAudit" (
    "id" TEXT NOT NULL,
    "bayCode" TEXT NOT NULL,
    "imageSha256" TEXT NOT NULL,
    "reviewStatus" TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED',
    "reviewerInitials" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShelfAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestockTask" (
    "id" TEXT NOT NULL,
    "shelfAuditId" TEXT NOT NULL,
    "ean13" TEXT,
    "detectedLabel" TEXT NOT NULL,
    "issueType" TEXT NOT NULL,
    "shelfPriceCents" INTEGER,
    "expectedPriceCents" INTEGER,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RestockTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApiKey_keyHash_key" ON "ApiKey"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX "GatewayAuditLog_requestId_key" ON "GatewayAuditLog"("requestId");

-- CreateIndex
CREATE INDEX "GatewayAuditLog_tenantId_createdAt_idx" ON "GatewayAuditLog"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SiteAudit_scanRunId_key" ON "SiteAudit"("scanRunId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogSku_ean13_key" ON "CatalogSku"("ean13");

-- AddForeignKey
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GatewayAuditLog" ADD CONSTRAINT "GatewayAuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScanRun" ADD CONSTRAINT "ScanRun_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineMention" ADD CONSTRAINT "EngineMention_scanRunId_fkey" FOREIGN KEY ("scanRunId") REFERENCES "ScanRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAudit" ADD CONSTRAINT "SiteAudit_scanRunId_fkey" FOREIGN KEY ("scanRunId") REFERENCES "ScanRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestockTask" ADD CONSTRAINT "RestockTask_shelfAuditId_fkey" FOREIGN KEY ("shelfAuditId") REFERENCES "ShelfAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
