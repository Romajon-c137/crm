CREATE TABLE "WazzupAsset" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WazzupAsset_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WazzupAsset_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "WazzupAsset_tenantId_createdAt_idx" ON "WazzupAsset"("tenantId","createdAt");
ALTER TABLE "WazzupMessage" ADD COLUMN "assetId" TEXT;
ALTER TABLE "WazzupMessage" ADD CONSTRAINT "WazzupMessage_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "WazzupAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "WazzupMessage_assetId_idx" ON "WazzupMessage"("assetId");
