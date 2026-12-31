ALTER TABLE "WazzupMessage" ADD COLUMN "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE TABLE "WazzupRead" (
 "tenantId" TEXT NOT NULL, "channelId" TEXT NOT NULL, "userId" TEXT NOT NULL, phone TEXT NOT NULL, "readAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "WazzupRead_pkey" PRIMARY KEY ("tenantId","channelId","userId",phone),
 CONSTRAINT "WazzupRead_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "WazzupRead_user_fkey" FOREIGN KEY ("userId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "WazzupRead_userId_idx" ON "WazzupRead"("userId");
CREATE INDEX "WazzupMessage_unread_idx" ON "WazzupMessage"("tenantId","channelId",phone,"receivedAt") WHERE direction='inbound' AND NOT deleted;
