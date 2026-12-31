BEGIN;
CREATE TABLE "PhoneIdentity" (
  "identityId" text PRIMARY KEY REFERENCES "Identity"(id) ON DELETE CASCADE,
  phone text UNIQUE NOT NULL CHECK (phone ~ '^[1-9][0-9]{7,14}$'),
  "welcomedAt" timestamptz
);
CREATE TABLE "PhoneInvite" (
 id text PRIMARY KEY, "tenantId" text NOT NULL REFERENCES "Tenant"(id),
 "roleId" text NOT NULL REFERENCES "Role"(id) ON DELETE CASCADE,
 phone text NOT NULL, name text NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(),
 "expiresAt" timestamptz NOT NULL DEFAULT now()+interval '72 hours',
 "sentAt" timestamptz, "openedAt" timestamptz, "acceptedAt" timestamptz, "revokedAt" timestamptz,
 UNIQUE ("tenantId",phone)
);
CREATE TABLE "SystemSender" (
 id integer PRIMARY KEY CHECK(id=1), "tenantId" text NOT NULL REFERENCES "Tenant"(id),
 "channelId" text NOT NULL, "failedAt" timestamptz, "lastSent" timestamptz
);
COMMIT;
