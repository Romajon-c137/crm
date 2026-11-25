BEGIN;

CREATE TABLE "Pipeline" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Pipeline_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Pipeline_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Pipeline_tenantId_id_key" ON "Pipeline"("tenantId", "id");
CREATE UNIQUE INDEX "Pipeline_tenantId_name_key" ON "Pipeline"("tenantId", "name");
CREATE UNIQUE INDEX "Pipeline_tenantId_default_key" ON "Pipeline"("tenantId") WHERE "isDefault";

INSERT INTO "Pipeline" ("id", "tenantId", "name", "isDefault")
SELECT 'default-' || "id", "id", 'Основная', true FROM "Tenant";

ALTER TABLE "PipelineStage" ADD COLUMN "pipelineId" TEXT;
UPDATE "PipelineStage" SET "pipelineId" = 'default-' || "tenantId";
ALTER TABLE "PipelineStage" ALTER COLUMN "pipelineId" SET NOT NULL;
ALTER TABLE "PipelineStage" ADD CONSTRAINT "PipelineStage_tenantId_pipelineId_fkey"
    FOREIGN KEY ("tenantId", "pipelineId") REFERENCES "Pipeline"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

DROP INDEX "PipelineStage_tenantId_order_idx";
DROP INDEX "PipelineStage_tenantId_kind_closed_key";
CREATE INDEX "PipelineStage_tenantId_pipelineId_order_idx" ON "PipelineStage"("tenantId", "pipelineId", "order");
CREATE UNIQUE INDEX "PipelineStage_pipelineId_kind_closed_key" ON "PipelineStage"("pipelineId", "kind") WHERE "kind" IN ('WON', 'LOST');

COMMIT;
