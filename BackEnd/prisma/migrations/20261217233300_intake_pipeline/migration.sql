CREATE TABLE "IntakePipeline" (
  "tenantId" TEXT NOT NULL,
  "source" TEXT NOT NULL CHECK ("source" IN ('wazzup','phone')),
  "channelId" TEXT NOT NULL,
  "pipelineId" TEXT NOT NULL,
  PRIMARY KEY ("tenantId","source","channelId"),
  CONSTRAINT "IntakePipeline_tenantId_pipelineId_fkey" FOREIGN KEY ("tenantId","pipelineId")
    REFERENCES "Pipeline" ("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
