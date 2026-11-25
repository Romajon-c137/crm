BEGIN;

ALTER TABLE "Tenant" ADD COLUMN "dealNumberCounter" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Deal" ADD COLUMN "number" INTEGER;

WITH numbered AS (
    SELECT id, row_number() OVER (PARTITION BY "tenantId" ORDER BY "createdAt", id) AS number
    FROM "Deal"
)
UPDATE "Deal" d SET "number" = numbered.number FROM numbered WHERE d.id = numbered.id;

UPDATE "Tenant" t SET "dealNumberCounter" = counts.last_number
FROM (SELECT "tenantId", max("number") AS last_number FROM "Deal" GROUP BY "tenantId") counts
WHERE t.id = counts."tenantId";

ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_dealNumberCounter_range" CHECK ("dealNumberCounter" BETWEEN 0 AND 9999);
ALTER TABLE "Deal" ALTER COLUMN "number" SET DEFAULT 0;
ALTER TABLE "Deal" ALTER COLUMN "number" SET NOT NULL;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_number_range" CHECK ("number" BETWEEN 1 AND 9999);
CREATE UNIQUE INDEX "Deal_tenantId_number_key" ON "Deal"("tenantId", "number");

CREATE FUNCTION allocate_deal_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "Tenant"
    SET "dealNumberCounter" = "dealNumberCounter" + 1
    WHERE id = NEW."tenantId" AND "dealNumberCounter" < 9999
    RETURNING "dealNumberCounter" INTO NEW."number";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Deal number range exhausted' USING ERRCODE = '23514', CONSTRAINT = 'Deal_number_range';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "Deal_allocate_number"
BEFORE INSERT ON "Deal"
FOR EACH ROW EXECUTE FUNCTION allocate_deal_number();

CREATE FUNCTION preserve_deal_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."number" IS DISTINCT FROM OLD."number" OR NEW."tenantId" IS DISTINCT FROM OLD."tenantId" THEN
        RAISE EXCEPTION 'Deal number is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "Deal_preserve_number"
BEFORE UPDATE OF "number", "tenantId" ON "Deal"
FOR EACH ROW EXECUTE FUNCTION preserve_deal_number();

COMMIT;
