CREATE TABLE "WazzupInboundDialog" (
    "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "channelId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "avatarUrl" TEXT,
    PRIMARY KEY ("tenantId", "channelId", "phone")
);
