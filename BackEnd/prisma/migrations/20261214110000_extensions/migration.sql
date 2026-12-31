CREATE TABLE "TelephonyExtension" (
 "tenantId" TEXT NOT NULL, "connectionId" TEXT NOT NULL, extension TEXT NOT NULL,
 "userId" TEXT,
 PRIMARY KEY ("tenantId","connectionId",extension),
 FOREIGN KEY ("tenantId","connectionId") REFERENCES "TelephonyConnection"("tenantId",id) ON DELETE CASCADE,
 FOREIGN KEY ("tenantId","userId") REFERENCES "User"("tenantId",id)
);
