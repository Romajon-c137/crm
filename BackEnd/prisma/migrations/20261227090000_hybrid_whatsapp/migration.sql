ALTER TABLE "MetaWhatsappEvent"
  ADD COLUMN "peerKey" TEXT,
  ADD COLUMN "inboundAt" TIMESTAMP(3),
  ADD COLUMN "stanzaId" TEXT,
  ADD COLUMN "inboxChannel" TEXT;
CREATE INDEX "MetaWhatsappEvent_connectionId_peerKey_inboundAt_idx"
  ON "MetaWhatsappEvent" ("connectionId","peerKey","inboundAt");
CREATE INDEX "MetaWhatsappEvent_connectionId_stanzaId_idx"
  ON "MetaWhatsappEvent" ("connectionId","stanzaId");
ALTER TABLE "WazzupMessage" ADD COLUMN "sentVia" TEXT;
