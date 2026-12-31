BEGIN;
CREATE TABLE "ContactFolder" (
 id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
 name TEXT NOT NULL, "parentId" TEXT,
 UNIQUE ("tenantId",id),
 FOREIGN KEY ("tenantId","parentId") REFERENCES "ContactFolder"("tenantId",id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
 CHECK (id <> "parentId")
);
CREATE UNIQUE INDEX "ContactFolder_sibling" ON "ContactFolder" ("tenantId",coalesce("parentId",''),lower(name));
ALTER TABLE "Contact" ADD COLUMN "folderId" TEXT,
 ADD CONSTRAINT "Contact_folder_fk" FOREIGN KEY ("tenantId","folderId") REFERENCES "ContactFolder"("tenantId",id) ON DELETE NO ACTION;
CREATE INDEX "Contact_tenantId_folderId_idx" ON "Contact"("tenantId","folderId");
COMMIT;
