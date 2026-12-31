import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/common/services/prisma.service'
import { Prisma } from '../../../generated/prisma-client/client'

@Injectable()
export class InboxSummary {
  constructor(private readonly prisma: PrismaService) {}
  async list(tenantId: string, userId: string, phones: string[]) {
    if (!phones.length) return []
    return this.prisma.$queryRaw<
      Array<{
        phone: string
        text: string | null
        type: string
        status: string | null
        direction: string
        sentAt: Date
        deleted: boolean
        unread: number
      }>
    >(Prisma.sql`
    SELECT latest.*, COALESCE(unread.total,0)::int AS unread FROM (
      SELECT DISTINCT ON (phone) phone,text,type,status,direction,"sentAt",deleted
      FROM "WazzupMessage" WHERE "tenantId"=${tenantId} AND phone IN (${Prisma.join(phones)})
      ORDER BY phone,"sentAt" DESC,id DESC
    ) latest LEFT JOIN (
      SELECT m.phone,COUNT(*) AS total FROM "WazzupMessage" m
      LEFT JOIN "WazzupRead" r ON r."tenantId"=m."tenantId" AND r."channelId"=m."channelId" AND r.phone=m.phone AND r."userId"=${userId}
      WHERE m."tenantId"=${tenantId} AND m.phone IN (${Prisma.join(phones)})
      AND m.direction='inbound' AND NOT m.deleted AND m."receivedAt">COALESCE(r."readAt",'1970-01-01'::timestamp)
      GROUP BY m.phone
    ) unread ON unread.phone=latest.phone
  `)
  }
  async readFeed(tenantId: string, userId: string, key: string, at: Date) {
    await this.prisma.$executeRaw`
      INSERT INTO "WazzupRead" ("tenantId","channelId","userId",phone,"readAt")
      VALUES (${tenantId},'inbox:feeds',${userId},${key},${at})
      ON CONFLICT ("tenantId","channelId","userId",phone) DO UPDATE SET "readAt"=GREATEST("WazzupRead"."readAt",EXCLUDED."readAt")
    `
  }
  async read(tenantId: string, userId: string, phone: string, receivedAt: Date) {
    await this.prisma.$executeRaw`
    INSERT INTO "WazzupRead" ("tenantId","channelId","userId",phone,"readAt") SELECT DISTINCT "tenantId","channelId",${userId}::text,phone,${receivedAt}::timestamp FROM "WazzupMessage"
    WHERE "tenantId"=${tenantId} AND phone=${phone}
    ON CONFLICT ("tenantId","channelId","userId",phone) DO UPDATE SET "readAt"=GREATEST("WazzupRead"."readAt",EXCLUDED."readAt")
  `
  }
}
