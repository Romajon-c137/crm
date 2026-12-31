CREATE TABLE "TenantWazzupConnection" (
    "tenantId" TEXT PRIMARY KEY REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "encryptedKey" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "phone" TEXT NOT NULL
);
