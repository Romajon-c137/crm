ALTER TABLE "TenantWazzupConnection"
ADD COLUMN "oauthRefresh" TEXT,
ADD COLUMN "oauthExpiresAt" TIMESTAMP(3);
