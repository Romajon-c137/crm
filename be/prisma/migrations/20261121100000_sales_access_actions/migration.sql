BEGIN;

INSERT INTO "Permission" (id, action, subject, description)
VALUES ('sales-contact-import', 'import', 'Contact', 'Import contacts'),
       ('sales-deal-move', 'move', 'Deal', 'Move deals between stages')
ON CONFLICT (action, subject) DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId", conditions)
SELECT rp."roleId", new_permission.id, rp.conditions
FROM "RolePermission" rp
JOIN "Permission" old_permission ON old_permission.id = rp."permissionId"
JOIN "Permission" new_permission ON new_permission.subject = old_permission.subject
WHERE (old_permission.subject = 'Deal' AND old_permission.action = 'update' AND new_permission.action = 'move')
   OR (old_permission.subject = 'Contact' AND old_permission.action = 'create' AND new_permission.action = 'import')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

COMMIT;
