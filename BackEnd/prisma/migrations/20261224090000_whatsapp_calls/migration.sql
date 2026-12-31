-- CreateTable
CREATE TABLE "WaLine" (
    "tenantId" TEXT NOT NULL,
    "sid" TEXT NOT NULL,
    "generation" TEXT NOT NULL,
    "phone" TEXT,
    "state" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaLine_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "WaCall" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "generation" TEXT NOT NULL,
    "sid" TEXT NOT NULL,
    "providerId" TEXT,
    "requestKey" TEXT,
    "direction" TEXT NOT NULL,
    "video" BOOLEAN NOT NULL,
    "line" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "contactId" TEXT,
    "dealId" TEXT,
    "channelId" TEXT,
    "initiator" TEXT,
    "operator" TEXT,
    "ownerToken" TEXT NOT NULL,
    "ticket" TEXT,
    "ticketUntil" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "skipped" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "WaCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaFile" (
    "tenantId" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "retryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires" TIMESTAMP(3) NOT NULL,
    "digest" TEXT,
    "data" BYTEA,

    CONSTRAINT "WaFile_pkey" PRIMARY KEY ("tenantId","callId","kind")
);

-- CreateTable
CREATE TABLE "WaAudit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaLine_sid_key" ON "WaLine"("sid");

-- CreateIndex
CREATE UNIQUE INDEX "WaLine_generation_key" ON "WaLine"("generation");

-- CreateIndex
CREATE UNIQUE INDEX "WaLine_phone_key" ON "WaLine"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "WaCall_ownerToken_key" ON "WaCall"("ownerToken");

-- CreateIndex
CREATE INDEX "WaCall_tenantId_createdAt_id_idx" ON "WaCall"("tenantId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WaCall_tenantId_sid_providerId_key" ON "WaCall"("tenantId", "sid", "providerId");

-- CreateIndex
CREATE UNIQUE INDEX "WaCall_tenantId_requestKey_key" ON "WaCall"("tenantId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "WaCall_tenantId_id_key" ON "WaCall"("tenantId", "id");

-- CreateIndex
CREATE INDEX "WaFile_status_retryAt_idx" ON "WaFile"("status", "retryAt");

-- CreateIndex
CREATE INDEX "WaAudit_tenantId_callId_idx" ON "WaAudit"("tenantId", "callId");

-- AddForeignKey
ALTER TABLE "WaFile" ADD CONSTRAINT "WaFile_tenantId_callId_fkey" FOREIGN KEY ("tenantId", "callId") REFERENCES "WaCall"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE UNIQUE INDEX "WaCall_busy" ON "WaCall" ("tenantId",operator) WHERE "endedAt" IS NULL AND operator IS NOT NULL;
CREATE UNIQUE INDEX "WaCall_provider_global" ON "WaCall" ("providerId") WHERE "providerId" IS NOT NULL;
ALTER TABLE "WaLine" ADD CONSTRAINT "WaLine_tenant" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "WaCall" ADD CONSTRAINT "WaCall_tenant" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
