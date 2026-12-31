CREATE TABLE "WazzupMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'text',
    "text" TEXT,
    "mediaUrl" TEXT,
    "status" TEXT,
    "replyToMessageId" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "WazzupMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WazzupMessage_tenantId_channelId_messageId_key" ON "WazzupMessage"("tenantId", "channelId", "messageId");

CREATE INDEX "WazzupMessage_tenantId_channelId_phone_sentAt_id_idx" ON "WazzupMessage"("tenantId", "channelId", "phone", "sentAt", "id");

ALTER TABLE "WazzupMessage" ADD CONSTRAINT "WazzupMessage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
