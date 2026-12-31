BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE "IntakePipeline" DROP CONSTRAINT "IntakePipeline_source_check",
 ADD CONSTRAINT "IntakePipeline_source_check" CHECK ("source" IN ('wazzup','phone','telegram'));
CREATE TABLE "TelegramBot" (
 "id" TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "username" TEXT NOT NULL, "credential" TEXT
);
CREATE INDEX "TelegramBot_tenantId_idx" ON "TelegramBot"("tenantId");
CREATE TABLE "TelegramMessage" (
 "id" TEXT PRIMARY KEY, "botId" TEXT NOT NULL REFERENCES "TelegramBot"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "peer" TEXT NOT NULL, "externalId" INTEGER NOT NULL, "outgoing" BOOLEAN NOT NULL,
 "sentAt" TIMESTAMP(3) NOT NULL, "version" INTEGER NOT NULL, "payload" TEXT NOT NULL, "contactId" TEXT
);
CREATE UNIQUE INDEX "TelegramMessage_botId_peer_externalId_key" ON "TelegramMessage"("botId","peer","externalId");
CREATE INDEX "TelegramMessage_botId_sentAt_idx" ON "TelegramMessage"("botId","sentAt");
COMMIT;
