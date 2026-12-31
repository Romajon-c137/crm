import { Injectable } from '@nestjs/common'
import { createHash, randomUUID } from 'crypto'
import slugify from 'slugify'
import { PrismaService } from 'src/common/services/prisma.service'
import { RedisService } from 'src/common/services/redis.service'
import { SESSION_REVOKED_CHANNEL } from 'src/common/services/session-revocation.service'
import { SharedUserRepository } from 'src/common/repositories/shared-user.repo'
import { AccountSession, conflict, multiEnabled } from './workspaces'
import { rootLogger } from 'src/common/logger/root-logger'

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: SharedUserRepository,
    private readonly redis: RedisService,
  ) {}

  async list({ sid, identityId }: AccountSession) {
    const current = await this.prisma.workspaceSession.findUniqueOrThrow({
      where: { id: sid, identityId },
      select: {
        context: true,
        memberId: true,
        identity: {
          select: {
            members: {
              where: { deletedAt: null },
              orderBy: { createdAt: 'asc' },
              select: {
                id: true,
                tenant: { select: { id: true, name: true, slug: true, status: true } },
                role: { select: { name: true, tenantId: true } },
              },
            },
          },
        },
      },
    })
    const members = current.identity.members.filter((member) => member.role.tenantId === member.tenant.id)
    const active = members.find((m) => m.id === current.memberId && m.tenant.status === 'ACTIVE')
    return {
      context: current.context,
      activeTenantId: active?.tenant.id ?? null,
      canCreate: multiEnabled() || !current.identity.members.length,
      workspaces: members.map((m) => ({ ...m.tenant, role: m.role.name })),
    }
  }

  async select(account: AccountSession, context: string, tenantId: string) {
    if (!context || context !== account.context) throw conflict()
    const { identityId, sid } = account
    const member = await this.prisma.user.findFirst({
      where: { identityId, tenantId, deletedAt: null, tenant: { status: 'ACTIVE' }, role: { tenantId } },
      select: { id: true },
    })
    if (!member) throw conflict()
    const result = await this.prisma.workspaceSession.updateMany({
      where: { id: sid, identityId, context, expiresAt: { gt: new Date() } },
      data: { memberId: member.id, context: randomUUID() },
    })
    if (!result.count) throw conflict()
    await this.redis
      .publish(SESSION_REVOKED_CHANNEL, { context })
      .catch(() => rootLogger.warn({ event: 'workspace.disconnect_failed' }))
    return this.list(account)
  }

  async create(account: AccountSession, context: string, body: { name: string; requestId: string }) {
    if (!context || context !== account.context) throw conflict()
    const creationKey = createHash('sha256')
      .update(account.identityId + ':' + body.requestId)
      .digest('hex')
    const slug =
      (slugify(body.name, { lower: true, strict: true }).slice(0, 48) || 'workspace') + '-' + creationKey.slice(0, 12)
    await this.users.createTenantIncludeUser({
      ...body,
      slug,
      creationKey,
      identityId: account.identityId,
      allowAdditional: multiEnabled(),
    })
    return this.list(account)
  }
}
