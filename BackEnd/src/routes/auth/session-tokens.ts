import { randomUUID } from 'crypto'
import { AppException, AuthErrorCode } from 'src/common/errors'
import { PrismaService } from 'src/common/services/prisma.service'
import { RedisService } from 'src/common/services/redis.service'
import { TokenService } from 'src/common/services/token.service'

// Redis rotates credentials, PostgreSQL owns the selection. A refresh never writes memberId or context.
export async function issueSession(
  prisma: PrismaService,
  token: TokenService,
  redis: RedisService,
  userId: string,
  existingSid?: string,
  generation?: number,
  verifiedHash?: string,
) {
  const sid = existingSid ?? randomUUID()
  const principal = { userId, sid, tenantId: '', role: '' }
  const [accessToken, refreshToken] = await Promise.all([
    token.signAccessToken(principal),
    token.signRefreshToken({ userId, sid }),
  ])
  const { exp } = await token.verifyRefreshToken(refreshToken)
  const expiresAt = new Date(exp * 1000)
  if (existingSid) {
    const renewed = await prisma.workspaceSession.updateMany({
      where: { id: sid, identityId: userId, expiresAt: { gt: new Date() }, identity: { disabledAt: null } },
      data: { expiresAt },
    })
    if (!renewed.count) throw AppException.unauthorized(AuthErrorCode.REFRESH_TOKEN_INVALID, 'Session expired')
  } else {
    await prisma.workspaceSession.deleteMany({ where: { expiresAt: { lte: new Date() } } })
    const data = { id: sid, identityId: userId, expiresAt }
    if (verifiedHash) {
      // Serialize the credential recheck with password changes and their session purge.
      await prisma.$transaction(async (tx) => {
        const [account] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Identity" WHERE id = ${userId} AND password = ${verifiedHash}
            AND "disabledAt" IS NULL FOR UPDATE
        `
        if (!account) throw AppException.unauthorized(AuthErrorCode.INVALID_CREDENTIALS, 'Credentials changed')
        await tx.workspaceSession.create({ data })
      })
    } else {
      await prisma.workspaceSession.create({ data })
    }
  }
  await redis.storeRefreshSession(refreshToken, principal, Math.max(1, Math.floor(exp - Date.now() / 1000)), generation)
  return { accessToken, refreshToken }
}
