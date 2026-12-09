CREATE UNIQUE INDEX "Deal_tenantId_id_key" ON "Deal"("tenantId", "id");

CREATE TABLE "DealField" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    CONSTRAINT "DealField_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DealField_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DealField_tenantId_id_key" ON "DealField"("tenantId", "id");

CREATE TABLE "DealFieldValue" (
    "tenantId" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "value" JSONB,
    "fileName" TEXT,
    "fileData" BYTEA,
    CONSTRAINT "DealFieldValue_pkey" PRIMARY KEY ("tenantId", "dealId", "fieldId"),
    CONSTRAINT "DealFieldValue_tenantId_dealId_fkey" FOREIGN KEY ("tenantId", "dealId") REFERENCES "Deal"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DealFieldValue_tenantId_fieldId_fkey" FOREIGN KEY ("tenantId", "fieldId") REFERENCES "DealField"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "DealFieldValue_tenantId_fieldId_idx" ON "DealFieldValue"("tenantId", "fieldId");
