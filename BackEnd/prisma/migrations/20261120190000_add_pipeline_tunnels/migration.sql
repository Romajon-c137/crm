BEGIN;

CREATE UNIQUE INDEX "PipelineStage_tenantId_id_key" ON "PipelineStage"("tenantId", "id");

CREATE TABLE "PipelineStageTunnel" (
    "tenantId" TEXT NOT NULL,
    "sourceStageId" TEXT NOT NULL,
    "targetStageId" TEXT NOT NULL,
    CONSTRAINT "PipelineStageTunnel_pkey" PRIMARY KEY ("tenantId", "sourceStageId"),
    CONSTRAINT "PipelineStageTunnel_distinct_stages" CHECK ("sourceStageId" <> "targetStageId"),
    CONSTRAINT "PipelineStageTunnel_tenantId_sourceStageId_fkey"
        FOREIGN KEY ("tenantId", "sourceStageId") REFERENCES "PipelineStage"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PipelineStageTunnel_tenantId_targetStageId_fkey"
        FOREIGN KEY ("tenantId", "targetStageId") REFERENCES "PipelineStage"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PipelineStageTunnel_tenantId_targetStageId_idx" ON "PipelineStageTunnel"("tenantId", "targetStageId");

-- Apply the same policy to manual writes, imports and stage deletion reassignment.
-- A BEFORE trigger keeps the original Deal ID and returns the final stage to Prisma.
CREATE FUNCTION route_deal_through_pipeline_tunnels() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    destination "PipelineStage"%ROWTYPE;
    visited TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW."stageId" IS NOT DISTINCT FROM OLD."stageId" THEN
            RETURN NEW;
        END IF;
    END IF;

    WHILE NEW."stageId" IS NOT NULL LOOP
        IF NEW."stageId" = ANY(visited) THEN
            RAISE EXCEPTION 'Pipeline tunnel cycle' USING ERRCODE = '23514';
        END IF;
        visited := array_append(visited, NEW."stageId");

        SELECT stage.* INTO destination
        FROM "PipelineStageTunnel" AS tunnel
        JOIN "PipelineStage" AS stage ON stage."tenantId" = tunnel."tenantId" AND stage.id = tunnel."targetStageId"
        WHERE tunnel."tenantId" = NEW."tenantId" AND tunnel."sourceStageId" = NEW."stageId";

        EXIT WHEN NOT FOUND;
        NEW."stageId" := destination.id;
        NEW.stage := CASE destination.kind
            WHEN 'WON' THEN 'CLOSED_WON'::"DealStage"
            WHEN 'LOST' THEN 'CLOSED_LOST'::"DealStage"
            ELSE COALESCE(destination."legacyKey"::"DealStage", 'PROSPECT'::"DealStage")
        END;
    END LOOP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "Deal_route_pipeline_tunnels"
BEFORE INSERT OR UPDATE OF "stageId" ON "Deal"
FOR EACH ROW EXECUTE FUNCTION route_deal_through_pipeline_tunnels();

COMMIT;
