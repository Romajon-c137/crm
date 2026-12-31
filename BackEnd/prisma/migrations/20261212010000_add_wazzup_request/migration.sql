CREATE TABLE "WazzupRequest" (
    "tenantId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "messageId" TEXT,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WazzupRequest_pkey" PRIMARY KEY ("tenantId", "channelId", "requestId"),
    CONSTRAINT "WazzupRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "WazzupRequest_tenantId_channelId_createdAt_idx" ON "WazzupRequest"("tenantId", "channelId", "createdAt");
