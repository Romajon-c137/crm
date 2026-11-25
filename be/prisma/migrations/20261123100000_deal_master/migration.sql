ALTER TABLE "Pipeline" ADD COLUMN "assignMasterOnClaim" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Deal" ADD COLUMN "masterId" TEXT;
CREATE INDEX "Deal_tenantId_masterId_idx" ON "Deal"("tenantId", "masterId");
CREATE UNIQUE INDEX "User_tenantId_id_key" ON "User"("tenantId", "id");
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_masterId_fkey"
    FOREIGN KEY ("tenantId", "masterId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE "Pipeline" AS p
SET "assignMasterOnClaim" = true
FROM "Tenant" AS t
WHERE t.id = p."tenantId" AND t.slug = 'Bilal-compony' AND p.name = 'Производство';
