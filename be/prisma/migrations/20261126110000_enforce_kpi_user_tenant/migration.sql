BEGIN;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "KpiTarget" k
        LEFT JOIN "User" u
          ON u.id = k."userId"
         AND u."tenantId" = k."tenantId"
        WHERE u.id IS NULL
    ) THEN
        RAISE EXCEPTION 'KpiTarget contains users from another tenant or missing users; clean these rows before deploying';
    END IF;
END;
$$;

ALTER TABLE "KpiTarget" DROP CONSTRAINT "KpiTarget_userId_fkey";
ALTER TABLE "KpiTarget"
ADD CONSTRAINT "KpiTarget_tenantId_userId_fkey"
FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", id)
ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
