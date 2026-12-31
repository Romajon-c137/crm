CREATE TABLE "TelephonyCommand" (
 "tenantId" TEXT NOT NULL, "connectionId" TEXT NOT NULL, id TEXT NOT NULL,
 "userId" TEXT NOT NULL, "contactId" TEXT NOT NULL, extension TEXT NOT NULL, phone TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued', "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY ("tenantId","connectionId",id),
 FOREIGN KEY ("tenantId","connectionId") REFERENCES "TelephonyConnection"("tenantId",id),
 FOREIGN KEY ("tenantId","userId") REFERENCES "User"("tenantId",id),
 FOREIGN KEY ("tenantId","contactId") REFERENCES "Contact"("tenantId",id)
);
CREATE INDEX "TelephonyCommand_queue" ON "TelephonyCommand" ("connectionId",status,"createdAt");
