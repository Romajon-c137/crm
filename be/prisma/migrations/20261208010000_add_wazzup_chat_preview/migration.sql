CREATE TABLE "WazzupChatPreview" (
    "tenantId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "text" TEXT,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "WazzupChatPreview_pkey" PRIMARY KEY ("tenantId", "channelId", "phone"),
    CONSTRAINT "WazzupChatPreview_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
