BEGIN;
CREATE TABLE "Identity" (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  password TEXT, "disabledAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "User" ADD COLUMN "identityId" TEXT REFERENCES "Identity"(id) ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE UNIQUE INDEX "User_tenantId_identityId_key" ON "User" ("tenantId","identityId");
CREATE INDEX "User_identityId_idx" ON "User" ("identityId");
CREATE UNIQUE INDEX "User_tenantId_email_key" ON "User" ("tenantId",email);
ALTER TABLE "Account" ADD COLUMN "identityId" TEXT REFERENCES "Identity"(id) ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE INDEX "Account_identityId_idx" ON "Account" ("identityId");
CREATE TABLE "WorkspaceSession" (
  id TEXT PRIMARY KEY, "identityId" TEXT NOT NULL REFERENCES "Identity"(id) ON UPDATE CASCADE ON DELETE CASCADE,
  context TEXT NOT NULL, "memberId" TEXT REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "WorkspaceSession_identityId_idx" ON "WorkspaceSession" ("identityId");
CREATE INDEX "WorkspaceSession_memberId_idx" ON "WorkspaceSession" ("memberId");
CREATE INDEX "WorkspaceSession_expiresAt_idx" ON "WorkspaceSession" ("expiresAt");
ALTER TABLE "Tenant" ADD COLUMN "creationKey" TEXT UNIQUE;
COMMIT;
