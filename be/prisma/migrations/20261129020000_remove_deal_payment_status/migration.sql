BEGIN;

SET LOCAL lock_timeout = '5s';

UPDATE "AuditLog"
SET "changes" = "changes"::jsonb - 'isPaid'
WHERE "targetType" = 'DEAL'
  AND "changes"::jsonb ? 'isPaid';

ALTER TABLE "Deal" DROP COLUMN "isPaid";

COMMIT;
