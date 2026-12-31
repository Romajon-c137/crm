BEGIN;
CREATE TABLE "MetaWhatsappConnection" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "wabaId" TEXT NOT NULL,
  "phoneNumberId" TEXT NOT NULL UNIQUE,
  "displayPhone" TEXT NOT NULL,
  "verifiedName" TEXT,
  "encryptedToken" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "MetaWhatsappConnection_tenantId_idx" ON "MetaWhatsappConnection"("tenantId");
CREATE UNIQUE INDEX "MetaWhatsappConnection_tenantId_id_key" ON "MetaWhatsappConnection"("tenantId","id");
CREATE TABLE "MetaWhatsappEvent" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "encryptedPayload" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("tenantId","connectionId") REFERENCES "MetaWhatsappConnection"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE ("connectionId","eventKey")
);
CREATE INDEX "MetaWhatsappEvent_tenantId_createdAt_idx" ON "MetaWhatsappEvent"("tenantId","createdAt");
COMMIT;
