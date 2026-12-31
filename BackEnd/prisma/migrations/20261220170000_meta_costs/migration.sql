CREATE TABLE "MetaWhatsappCost" (
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "phoneNumberId" TEXT NOT NULL,
  "messageKey" TEXT NOT NULL,
  "authorId" TEXT,
  "sentAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "units" INTEGER,
  "freeTier" BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY ("tenantId","phoneNumberId","messageKey")
);
CREATE INDEX "MetaWhatsappCost_tenantId_sentAt_idx" ON "MetaWhatsappCost"("tenantId","sentAt");
CREATE INDEX "MetaWhatsappCost_tenantId_deliveredAt_idx" ON "MetaWhatsappCost"("tenantId","deliveredAt");
