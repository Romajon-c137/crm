CREATE TABLE "WorkspacePushSubscription" (
    "endpoint" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    CONSTRAINT "WorkspacePushSubscription_pkey" PRIMARY KEY ("endpoint"),
    CONSTRAINT "WorkspacePushSubscription_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "WorkspacePushSubscription_tenantId_userId_idx" ON "WorkspacePushSubscription"("tenantId", "userId");
