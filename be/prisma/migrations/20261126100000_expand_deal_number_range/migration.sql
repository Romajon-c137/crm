BEGIN;

ALTER TABLE "Tenant" DROP CONSTRAINT IF EXISTS "Tenant_dealNumberCounter_range";
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_dealNumberCounter_nonnegative"
CHECK ("dealNumberCounter" >= 0);

ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_number_range";
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_number_positive"
CHECK ("number" >= 1);

CREATE OR REPLACE FUNCTION allocate_deal_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "Tenant"
    SET "dealNumberCounter" = "dealNumberCounter" + 1
    WHERE id = NEW."tenantId"
    RETURNING "dealNumberCounter" INTO NEW."number";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Tenant not found for deal number allocation' USING ERRCODE = '23503';
    END IF;
    RETURN NEW;
END;
$$;

COMMIT;
