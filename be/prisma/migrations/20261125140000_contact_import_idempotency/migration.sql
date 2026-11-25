CREATE TABLE "ContactImportBatch" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "importKey" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContactImportBatch_tenantId_importKey_key"
ON "ContactImportBatch"("tenantId", "importKey");

CREATE INDEX "ContactImportBatch_tenantId_createdAt_idx"
ON "ContactImportBatch"("tenantId", "createdAt");

ALTER TABLE "ContactImportBatch"
ADD CONSTRAINT "ContactImportBatch_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
