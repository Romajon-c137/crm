-- During a controlled write pause. Never infer ownership from a name or email.
BEGIN;
LOCK TABLE "User","Account" IN SHARE ROW EXCLUSIVE MODE;
DO $$
DECLARE batch TEXT[];
BEGIN
 LOOP
   SELECT array_agg(id) INTO batch FROM (SELECT id FROM "User" WHERE "identityId" IS NULL ORDER BY id LIMIT 500) s;
   EXIT WHEN batch IS NULL;
   INSERT INTO "Identity"(id,email,name,password,"disabledAt","createdAt")
     SELECT id,email,name,password,"deletedAt","createdAt" FROM "User" WHERE id=ANY(batch);
   UPDATE "User" SET "identityId"=id WHERE id=ANY(batch);
 END LOOP;
 UPDATE "Account" a SET "identityId"=u."identityId" FROM "User" u WHERE a."userId"=u.id AND a."identityId" IS NULL;
 IF EXISTS (SELECT FROM "Account" WHERE "identityId" IS NULL)
 OR EXISTS (SELECT FROM "User" u LEFT JOIN "Identity" i ON u."identityId"=i.id
             WHERE i.id IS NULL OR i.email<>u.email)
 THEN RAISE EXCEPTION 'Unresolved identity mapping'; END IF;
END $$;
COMMIT;
