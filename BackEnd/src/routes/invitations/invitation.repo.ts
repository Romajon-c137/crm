import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/common/services/prisma.service'

@Injectable()
export class InvitationRepository {
  constructor(private readonly prismaService: PrismaService) {}

  async findByEmail(email: string, tenantId: string) {
    return this.prismaService.invitation.findFirst({
      where: { email, tenantId },
      include: { role: true },
    })
  }

  async create(
    payload: { email: string; roleId: string; tenantId: string; token: string; expiresAt: Date },
    previous?: { id: string; token: string; status: 'PENDING' | 'EXPIRED' | 'REVOKED' | 'ACCEPTED' },
  ) {
    return this.prismaService.$transaction(async (tx) => {
      if (previous) {
        const { id, token, status } = previous
        const removed = await tx.invitation.deleteMany({
          where: { id, token, status, tenantId: payload.tenantId, email: payload.email },
        })
        if (removed.count !== 1) return null
      }
      return tx.invitation.create({
        data: { ...payload, status: 'PENDING' },
        include: { role: true },
      })
    })
  }

  async findManyByTenant(tenantId: string) {
    const invitations = await this.prismaService.invitation.findMany({
      where: { tenantId },
      include: { role: true },
      orderBy: { createdAt: 'desc' },
    })
    return invitations.map((inv) => ({
      ...inv,
      role: inv.role.name,
    }))
  }

  async findByIdAndTenant(id: string, tenantId: string) {
    return this.prismaService.invitation.findFirst({
      where: { id, tenantId },
      include: { role: true },
    })
  }

  async findByToken(token: string) {
    return this.prismaService.invitation.findUnique({
      where: { token },
      include: {
        tenant: { select: { name: true } },
        role: true,
      },
    })
  }

  async findDuplicateEmail(email: string, tenantId: string, excludeId: string) {
    return this.prismaService.invitation.findFirst({
      where: {
        tenantId,
        email,
        id: { not: excludeId },
      },
    })
  }

  async expirePending(id: string, token: string, now: Date) {
    return this.prismaService.invitation.updateMany({
      where: { id, token, status: 'PENDING', expiresAt: { lte: now } },
      data: { status: 'EXPIRED' },
    })
  }

  async updatePending(
    id: string,
    expectedToken: string,
    data: {
      email?: string
      token: string
      expiresAt?: Date
      roleId?: string
    },
  ) {
    const result = await this.prismaService.invitation.updateMany({
      where: { id, token: expectedToken, status: 'PENDING' },
      data,
    })
    if (result.count !== 1) return null
    return this.prismaService.invitation.findUnique({
      where: { id, token: data.token, status: 'PENDING' },
      include: { role: true },
    })
  }

  async revokePending(id: string, expectedToken: string) {
    return this.prismaService.invitation.deleteMany({
      where: { id, token: expectedToken, status: 'PENDING' },
    })
  }
}
