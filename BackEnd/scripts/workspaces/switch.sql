-- Separate cutover after verification, with all old writers stopped.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE "User" ALTER COLUMN "identityId" SET NOT NULL;
ALTER TABLE "Account" ALTER COLUMN "identityId" SET NOT NULL, ALTER COLUMN "userId" DROP NOT NULL;
-- Global uniqueness now lives on Identity.email. Memberships keep per-tenant uniqueness.
DROP INDEX IF EXISTS "User_email_key";
COMMIT;
