ALTER TABLE "Tenant" ADD COLUMN "callMode" TEXT NOT NULL DEFAULT 'both' CHECK ("callMode" IN ('sip','mobile','both'));
