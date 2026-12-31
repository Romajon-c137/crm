import type { PrismaService } from 'src/common/services/prisma.service'
import type { RedisService } from 'src/common/services/redis.service'
import { SESSION_REVOKED_CHANNEL } from 'src/common/services/session-revocation.service'
import { rootLogger } from 'src/common/logger/root-logger'

export async function updateWorkspaceStatus(
  prisma: PrismaService,
  redis: RedisService,
  tenantId: string,
  status: 'ACTIVE' | 'PENDING' | 'SUSPENDED',
) {
  const tenant = await prisma.$transaction(async (tx) => {
    const updated = await tx.tenant.update({ where: { id: tenantId }, data: { status } })
    if (status !== 'ACTIVE') {
      await tx.$executeRaw`
        UPDATE "WorkspaceSession" AS s SET "memberId" = NULL, context = gen_random_uuid()::text
        FROM "User" AS u WHERE s."memberId" = u.id AND u."tenantId" = ${tenantId}
      `
    }
    return updated
  })
  if (status !== 'ACTIVE') {
    await redis.publish(SESSION_REVOKED_CHANNEL, { tenantId }).catch(() => {
      rootLogger.warn({ event: 'workspace.disconnect_failed', tenantId })
    })
  }
  return tenant
}
