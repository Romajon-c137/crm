import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/common/services/prisma.service'
import { Prisma } from '../../../generated/prisma-client/client'
import { AuditLogChanges, GetAuditLogsQueryType } from './audit-logs.model'

@Injectable()
export class AuditLogsRepository {
  constructor(private readonly prismaService: PrismaService) {}

  // `client` lets a caller write the entry inside its own interactive
  // transaction, so the log commits or rolls back together with the change.
  create(
    params: {
      tenantId: string
      userId: string
      action: string
      targetType: string
      targetId: string
      targetName?: string | null
      changes: AuditLogChanges
    },
    client: Pick<Prisma.TransactionClient, 'auditLog'> = this.prismaService,
  ) {
    return client.auditLog.create({
      data: {
        tenantId: params.tenantId,
        userId: params.userId,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        targetName: params.targetName ?? null,
        changes: params.changes,
      },
    })
  }

  async getTargetHistory(tenantId: string, targetType: string, targetId: string, cursor?: string) {
    const where = { tenantId, targetType, targetId }
    const limit = 30
    const boundary = cursor
      ? await this.prismaService.auditLog.findFirst({
          where: { ...where, id: cursor },
          select: { id: true, createdAt: true },
        })
      : null
    if (cursor && !boundary) return { entries: [], nextCursor: null }

    const entries = await this.prismaService.auditLog.findMany({
      where: {
        ...where,
        ...(boundary && {
          OR: [{ createdAt: { lt: boundary.createdAt } }, { createdAt: boundary.createdAt, id: { lt: boundary.id } }],
        }),
      },
      select: {
        id: true,
        action: true,
        changes: true,
        createdAt: true,
        user: { select: { id: true, tenantId: true, name: true, avatarUrl: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    })

    return {
      entries: entries.slice(0, limit).map(({ user, ...entry }) => ({
        ...entry,
        user: user?.tenantId === tenantId ? { id: user.id, name: user.name, avatarUrl: user.avatarUrl } : null,
      })),
      nextCursor: entries.length > limit ? entries[limit - 1].id : null,
    }
  }

  async getLogsByTenant(params: { tenantId: string; query: GetAuditLogsQueryType }) {
    return this.prismaService.auditLog.findMany({
      where: {
        tenantId: params.tenantId,
        ...(params.query.action && { action: params.query.action }),
        ...(params.query.targetType && { targetType: params.query.targetType }),
        ...(params.query.userId && { userId: params.query.userId }),
        ...(params.query.search && {
          OR: [
            { targetName: { contains: params.query.search, mode: 'insensitive' } },
            { user: { name: { contains: params.query.search, mode: 'insensitive' } } },
          ],
        }),
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
      take: params.query.limit + 1,
      cursor: params.query.cursor ? { id: params.query.cursor } : undefined,
      skip: params.query.cursor ? 1 : 0,
      orderBy: { createdAt: 'desc' },
    })
  }
}
