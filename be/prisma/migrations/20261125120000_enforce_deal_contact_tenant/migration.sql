CREATE UNIQUE INDEX "Contact_tenantId_id_key" ON "Contact"("tenantId", "id");

ALTER TABLE "Deal" ADD CONSTRAINT "Deal_tenantId_contactId_fkey"
    FOREIGN KEY ("tenantId", "contactId") REFERENCES "Contact"("tenantId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Deal" AS d
    LEFT JOIN "Contact" AS c
      ON c."tenantId" = d."tenantId" AND c.id = d."contactId"
    WHERE c.id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Cannot validate Deal tenant/contact ownership: cross-tenant or missing contact references exist';
  END IF;
END $$;

ALTER TABLE "Deal" VALIDATE CONSTRAINT "Deal_tenantId_contactId_fkey";
