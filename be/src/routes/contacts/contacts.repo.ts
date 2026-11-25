import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/common/services/prisma.service'
import { Contact, Prisma } from '../../../generated/prisma-client/client'
import { CreateContactBodyType, GetContactsQueryType, UpdateContactBodyType } from './contacts.model'

@Injectable()
export class ContactsRepository {
  constructor(private readonly prismaService: PrismaService) {}

  runTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prismaService.$transaction(fn)
  }

  findImportBatch(tenantId: string, importKey: string) {
    return this.prismaService.contactImportBatch.findUnique({
      where: { tenantId_importKey: { tenantId, importKey } },
    })
  }

  createImportBatch(tenantId: string, importKey: string, count: number, tx: Prisma.TransactionClient) {
    return tx.contactImportBatch.create({ data: { tenantId, importKey, count } })
  }

  create(
    ownerId: string,
    data: CreateContactBodyType,
    client: Pick<Prisma.TransactionClient, 'contact'> = this.prismaService,
    tenantId?: string,
  ): Promise<Contact> {
    return client.contact.create({
      data: {
        ...(tenantId && { tenantId }),
        ownerId,
        name: data.name,
        email: data.email ?? null,
        phone: data.phone ?? null,
        company: data.company ?? null,
        position: data.position ?? null,
        address: data.address ?? null,
        city: data.city ?? null,
        bin: data.bin ?? null,
        legalAddress: data.legalAddress ?? null,
        bankAccount: data.bankAccount ?? null,
        bik: data.bik ?? null,
        tags: data.tags ?? [],
        channel: data.channel ?? null,
      },
    })
  }

  findAll(query: GetContactsQueryType, filters?: { ownerId?: string }) {
    return this.prismaService.contact.findMany({
      where: {
        deletedAt: null,
        ...(filters?.ownerId && { ownerId: filters.ownerId }),
        ...(query.tag && {
          tags: { has: query.tag },
        }),
        ...(query.city && { city: query.city }),
        OR: query.search
          ? [
              { name: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ]
          : undefined,
      },
      include: {
        deals: { where: { deletedAt: null } },
        activities: { orderBy: { date: 'desc' }, take: 10 },
      },
      take: query.limit + 1,
      cursor: query.cursor ? { id: query.cursor } : undefined,
      skip: query.cursor ? 1 : 0,
      orderBy: { createdAt: 'desc' },
    })
  }

  findOne(contactId: string, filters?: { ownerId?: string }) {
    return this.prismaService.contact.findFirst({
      where: {
        id: contactId,
        deletedAt: null,
        ...(filters?.ownerId && { ownerId: filters.ownerId }),
      },
      include: {
        deals: { where: { deletedAt: null } },
        activities: { orderBy: { date: 'desc' }, take: 10 },
      },
    })
  }

  findActiveInTenant(tenantId: string, contactId: string) {
    return this.prismaService.contact.findFirst({
      where: { id: contactId, tenantId, deletedAt: null },
    })
  }

  update(
    contactId: string,
    data: UpdateContactBodyType,
    client: Pick<Prisma.TransactionClient, 'contact'> = this.prismaService,
    tenantId?: string,
  ): Promise<Contact> {
    return client.contact.update({
      where: { id: contactId, deletedAt: null, ...(tenantId && { tenantId }) },
      data: { ...data },
    })
  }

  delete(contactId: string) {
    return this.prismaService.contact.update({
      where: { id: contactId },
      data: { deletedAt: new Date() },
    })
  }

  findDeleted(contactId: string, filters?: { ownerId?: string }) {
    return this.prismaService.contact.findFirst({
      where: {
        id: contactId,
        deletedAt: { not: null },
        ...(filters?.ownerId && { ownerId: filters.ownerId }),
      },
    })
  }

  restore(contactId: string) {
    return this.prismaService.contact.update({
      where: { id: contactId },
      data: { deletedAt: null },
    })
  }

  async isWorkspaceMember(tenantId: string, id: string) {
    return !!(await this.prismaService.user.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: { id: true },
    }))
  }

  findActiveWorkspaceUsers(tenantId: string) {
    return this.prismaService.user.findMany({
      where: { tenantId, deletedAt: null },
      select: { id: true, email: true },
    })
  }

  // Find User by email to assign as Owner
  findUserByEmail(email: string) {
    return this.prismaService.user.findFirst({
      where: { email, deletedAt: null },
    })
  }

  // Search for existing Contact by email or phone number
  async findMatchesByEmailOrPhone(
    email?: string | null,
    phone?: string | null,
    client: Pick<Prisma.TransactionClient, 'contact'> = this.prismaService,
    tenantId?: string,
  ): Promise<Contact[]> {
    if (!email && !phone) return []
    return client.contact.findMany({
      where: {
        ...(tenantId && { tenantId }),
        deletedAt: null,
        OR: [...(email ? [{ email }] : []), ...(phone ? [{ phone }] : [])],
      },
      take: 2,
    })
  }
}
