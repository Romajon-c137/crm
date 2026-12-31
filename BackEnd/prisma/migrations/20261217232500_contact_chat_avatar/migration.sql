-- Keep the provider URL in one place. Re-evaluate ownership when numbers or channels change.
CREATE VIEW "ContactChatAvatar" AS
WITH numbers AS (
  SELECT "tenantId", regexp_replace(phone, '[+[:space:]().-]', '', 'g') AS phone, min(id) AS "contactId"
  FROM "Contact"
  WHERE "deletedAt" IS NULL AND phone IS NOT NULL
  GROUP BY 1, 2
  HAVING count(*) = 1
)
SELECT n."tenantId", n."contactId", d."avatarUrl"
FROM numbers n
JOIN "TenantWazzupConnection" w USING ("tenantId")
JOIN "WazzupInboundDialog" d
  ON d."tenantId" = n."tenantId" AND d."channelId" = w."channelId" AND d.phone = n.phone
WHERE n.phone ~ '^[1-9][0-9]{7,14}$' AND d."avatarUrl" LIKE 'https://store.wazzup24.com/%';
