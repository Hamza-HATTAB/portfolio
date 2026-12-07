-- CreateEnum
CREATE TYPE "JobStepState" AS ENUM ('PENDING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ProviderAttemptStatus" AS ENUM ('RESERVED', 'SETTLED', 'UNKNOWN');

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "principalId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "response" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "aggregateVersion" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseOwner" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobStep" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "state" "JobStepState" NOT NULL DEFAULT 'PENDING',
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "resultRef" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperationEvent" (
    "workspaceId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OperationEvent_pkey" PRIMARY KEY ("workspaceId","operationId","seq")
);

-- CreateTable
CREATE TABLE "SpendBucket" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "capMicroEur" BIGINT NOT NULL,
    "reservedMicroEur" BIGINT NOT NULL DEFAULT 0,
    "settledMicroEur" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "SpendBucket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderAttempt" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "ProviderAttemptStatus" NOT NULL DEFAULT 'RESERVED',
    "providerRequestId" TEXT,
    "reservedMicroEur" BIGINT NOT NULL,
    "actualMicroEur" BIGINT,
    "usage" JSONB,
    "priceVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "spendBucketId" TEXT NOT NULL,

    CONSTRAINT "ProviderAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_workspaceId_principalId_operation_key_key" ON "IdempotencyRecord"("workspaceId", "principalId", "operation", "key");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_logical_event_key" ON "OutboxEvent"("workspaceId", "type", "aggregateId", "aggregateVersion");

-- CreateIndex
CREATE UNIQUE INDEX "JobStep_workspaceId_operationId_step_inputHash_key" ON "JobStep"("workspaceId", "operationId", "step", "inputHash");

-- CreateIndex
CREATE INDEX "OperationEvent_workspaceId_operationId_seq_idx" ON "OperationEvent"("workspaceId", "operationId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "SpendBucket_workspaceId_period_currency_key" ON "SpendBucket"("workspaceId", "period", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "SpendBucket_workspaceId_id_key" ON "SpendBucket"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderAttempt_workspaceId_operationId_step_ordinal_key" ON "ProviderAttempt"("workspaceId", "operationId", "step", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "ScanRun_id_workspaceId_key" ON "ScanRun"("id", "workspaceId");

-- AddForeignKey
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobStep" ADD CONSTRAINT "JobStep_operationId_workspaceId_fkey" FOREIGN KEY ("operationId", "workspaceId") REFERENCES "ScanRun"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperationEvent" ADD CONSTRAINT "OperationEvent_operationId_workspaceId_fkey" FOREIGN KEY ("operationId", "workspaceId") REFERENCES "ScanRun"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpendBucket" ADD CONSTRAINT "SpendBucket_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderAttempt" ADD CONSTRAINT "ProviderAttempt_workspaceId_spendBucketId_fkey" FOREIGN KEY ("workspaceId", "spendBucketId") REFERENCES "SpendBucket"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderAttempt" ADD CONSTRAINT "ProviderAttempt_operationId_workspaceId_fkey" FOREIGN KEY ("operationId", "workspaceId") REFERENCES "ScanRun"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Pending queue scan
CREATE INDEX "OutboxEvent_unsent_availableAt_idx"
ON "OutboxEvent" ("availableAt") WHERE "sentAt" IS NULL;

-- Ledger invariants
ALTER TABLE "SpendBucket" ADD CONSTRAINT "SpendBucket_amounts_check"
CHECK ("capMicroEur" >= 0 AND "reservedMicroEur" >= 0 AND "settledMicroEur" >= 0
    AND "reservedMicroEur"::numeric + "settledMicroEur" <= "capMicroEur");

ALTER TABLE "ProviderAttempt" ADD CONSTRAINT "ProviderAttempt_amounts_check"
CHECK ("reservedMicroEur" > 0 AND ("actualMicroEur" IS NULL OR "actualMicroEur" >= 0)
    AND (("status" = 'SETTLED') = ("actualMicroEur" IS NOT NULL)));
