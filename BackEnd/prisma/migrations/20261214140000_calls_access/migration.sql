INSERT INTO "Permission" (id,action,subject,description)
VALUES ('call-read-all','read','Call','Просмотр всех звонков пространства')
ON CONFLICT (action,subject) DO NOTHING;
