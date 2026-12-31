\set ON_ERROR_STOP on
BEGIN READ ONLY;
-- Aggregate only. Each nonzero count must be investigated before switching.
WITH checks AS (
  SELECT 'User.role' AS relation, count(*) AS violations FROM "User" a JOIN "Role" b ON a."roleId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Invitation.role',count(*) FROM "Invitation" a JOIN "Role" b ON a."roleId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Deal.owner',count(*) FROM "Deal" a JOIN "User" b ON a."ownerId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Deal.stage',count(*) FROM "Deal" a JOIN "PipelineStage" b ON a."stageId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Contact.owner',count(*) FROM "Contact" a JOIN "User" b ON a."ownerId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Task.deal',count(*) FROM "Task" a JOIN "Deal" b ON a."dealId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Task.assignee',count(*) FROM "Task" a JOIN "User" b ON a."assigneeId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Activity.deal',count(*) FROM "Activity" a JOIN "Deal" b ON a."dealId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Activity.contact',count(*) FROM "Activity" a JOIN "Contact" b ON a."contactId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Activity.user',count(*) FROM "Activity" a JOIN "User" b ON a."userId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Channel.creator',count(*) FROM "Channel" a JOIN "User" b ON a."createdById"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'ChannelMember.user',count(*) FROM "ChannelMember" m JOIN "Channel" a ON m."channelId"=a.id JOIN "User" b ON m."userId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Message.channel',count(*) FROM "Message" a JOIN "Channel" b ON a."channelId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'Message.sender',count(*) FROM "Message" a JOIN "User" b ON a."senderId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'WazzupMessage.asset',count(*) FROM "WazzupMessage" a JOIN "WazzupAsset" b ON a."assetId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'WazzupRead.user',count(*) FROM "WazzupRead" a JOIN "User" b ON a."userId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'AiSuggestion.deal',count(*) FROM "AiSuggestion" a JOIN "Deal" b ON a."dealId"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'TenantAiCredential.updatedBy',count(*) FROM "TenantAiCredential" a JOIN "User" b ON a."updatedById"=b.id WHERE a."tenantId"<>b."tenantId"
  UNION ALL SELECT 'AuditLog.user',count(*) FROM "AuditLog" a JOIN "User" b ON a."userId"=b.id WHERE a."tenantId"<>b."tenantId"
)
SELECT * FROM checks ORDER BY relation;
COMMIT;
