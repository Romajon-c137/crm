BEGIN;
CREATE TABLE "TelephonyConnection" (
 id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL REFERENCES "Tenant"(id) ON UPDATE CASCADE,
 name TEXT NOT NULL, "encryptedKey" TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT true,
 UNIQUE ("tenantId",id), UNIQUE ("tenantId",name)
);
CREATE TABLE "TelephonyEvent" (
 "tenantId" TEXT NOT NULL, "connectionId" TEXT NOT NULL, "eventId" TEXT NOT NULL,
 "callId" TEXT NOT NULL, phase TEXT NOT NULL, direction TEXT NOT NULL, phone TEXT NOT NULL,
 extension TEXT, "at" TIMESTAMP(3) NOT NULL, "contactId" TEXT,
 PRIMARY KEY ("tenantId","connectionId","eventId"),
 FOREIGN KEY ("tenantId","connectionId") REFERENCES "TelephonyConnection"("tenantId",id) ON UPDATE CASCADE,
 FOREIGN KEY ("tenantId","contactId") REFERENCES "Contact"("tenantId",id) ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX "TelephonyEvent_tenantId_connectionId_callId_at_idx" ON "TelephonyEvent"("tenantId","connectionId","callId","at");
CREATE INDEX "TelephonyEvent_tenantId_contactId_at_idx" ON "TelephonyEvent"("tenantId","contactId","at");
COMMIT;
