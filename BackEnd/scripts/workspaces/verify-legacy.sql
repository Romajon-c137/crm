-- Execute during the write pause immediately after backfill, before switch.sql.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "User" u LEFT JOIN "Identity" i ON i.id=u."identityId"
    WHERE i.id IS DISTINCT FROM u.id OR i.email IS DISTINCT FROM u.email
       OR i.password IS DISTINCT FROM u.password OR i."disabledAt" IS DISTINCT FROM u."deletedAt"
  ) OR (SELECT count(*) FROM "Identity") <> (SELECT count(*) FROM "User") THEN
    RAISE EXCEPTION 'Legacy identity reconciliation failed';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "Account" a LEFT JOIN "User" u ON u.id=a."userId"
    WHERE u.id IS NULL OR a."identityId" IS DISTINCT FROM u."identityId"
  ) THEN
    RAISE EXCEPTION 'OAuth account mapping mismatch';
  END IF;
END $$;
COMMIT;
