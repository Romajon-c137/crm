import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common'
import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { ClsService } from 'nestjs-cls'

import env from 'src/common/config'
import { PrismaService } from 'src/common/services/prisma.service'
import { RedisService } from 'src/common/services/redis.service'
import { HashingService } from 'src/common/services/hashing.service'
import { SESSION_REVOKED_CHANNEL } from 'src/common/services/session-revocation.service'
import { getRoleWeight, getRequesterRoleWeight } from 'src/common/constants/role-hierarchy.constant'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { InboxRouter } from '../inbox/router'
import { availableChannels } from '../inbox/channel'
import { marker, phoneNumber } from './phone-utils'

type Invite = {
  id: string
  tenantId: string
  roleId: string
  phone: string
  name: string
  company: string
  role: string
}
type Google = { providerAccountId: string; emailVerified: boolean; email: string }
const invalid = () => new BadRequestException('INVITE_UNAVAILABLE')
const badCode = () => new BadRequestException('CODE_EXPIRED_OR_INVALID')
const sign = (s: string) =>
  createHmac('sha256', env.ACCESS_TOKEN_SECRET)
    .update('phone-v1:' + s)
    .digest('hex')
const inviteKey = (id: string) => id + '.' + sign('invite:' + id)
const link = (id: string) => new URL('/ru/join#' + inviteKey(id), env.FRONTEND_URL).href
const limitError = () => new HttpException('TRY_LATER', 429)

@Injectable()
export class PhoneService {
  constructor(
    private db: PrismaService,
    private redis: RedisService,
    private hasher: HashingService,
    private router: InboxRouter,
    private cls: ClsService,
  ) {}
  private async limit(key: string, n: number, seconds: number) {
    const count = await this.redis
      .getClient()
      .eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end;return n",
        1,
        'phone:rate:' + sign(key),
        seconds,
      )
    if (Number(count) > n) throw limitError()
  }
  async send(phone: string, body: string) {
    // Only internal templates may reach the platform sender. Never write to the tenant chat/outbox.
    return this.cls.run({ ifNested: 'override' }, async () => {
      const [line]=await this.db.$queryRaw<{tenantId:string;channelId:string}[]>`SELECT s."tenantId",s."channelId" FROM "SystemSender" s JOIN "Tenant" t ON t.id=s."tenantId" AND t.status='ACTIVE' WHERE s.id=1`
      if(!line)throw new ServiceUnavailableException('SENDER_UNAVAILABLE')
      try{
        const c=(await availableChannels(this.db,line.tenantId)).find(item=>item.channelId===line.channelId)
        if(!c?.ready)throw new Error()
        await this.router.transport(c).system(c,phone,marker+' '+body)
        await this.db
          .$executeRaw`UPDATE "SystemSender" SET "lastSent"=now(),"failedAt"=NULL WHERE id=1 AND "channelId"=${line.channelId}`
      } catch {
        await this.db
          .$executeRaw`UPDATE "SystemSender" SET "failedAt"=now() WHERE id=1 AND "channelId"=${line.channelId}`
        throw new ServiceUnavailableException('SENDER_UNAVAILABLE')
      }
    })
  }
  async channels() {
    const tenants=await this.db.tenant.findMany({where:{status:'ACTIVE'},select:{id:true,name:true}})
    const channels=[]
    for(const t of tenants){
      for(const c of await availableChannels(this.db,t.id)){
        if(c.ready)channels.push({...c,name:t.name})
      }
    }
    const [sender] = await this.db.$queryRaw<unknown[]>`SELECT * FROM "SystemSender" WHERE id=1`
    return { channels, sender: sender ?? null }
  }
  async updateNumber(actor: string, memberId: string, value: string, code?: string) {
    const phone = phoneNumber(value)
    const member = await this.db.user.findUnique({
      where: { id: memberId, deletedAt: null },
      select: { identityId: true },
    })
    if (!member) throw invalid()
    const id = member.identityId
    const key = 'change:' + actor + ':' + id + ':' + phone
    if (!code) {
      await this.limit('otp:' + phone, 1, 60)
      await this.limit('change:' + actor, 10, 3600)
      const pin = randomInt(100000, 1000000).toString()
      await this.redis.getClient().set('phone:otp:' + sign(key), sign(key + ':' + pin), 'EX', 300)
      await this.send(phone, 'Подтверждение нового номера CRM. Код ' + pin + '. Действует 5 минут.')
      return { sent: true }
    }
    await this.consume(key, phone, code)
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO "PhoneIdentity" ("identityId",phone,"welcomedAt") VALUES (${id},${phone},now()) ON CONFLICT ("identityId") DO UPDATE SET phone=excluded.phone`
      await tx.workspaceSession.deleteMany({ where: { identityId: id } })
    })
    await this.redis.deleteUserRefreshSessions(id)
    await this.redis.publish(SESSION_REVOKED_CHANNEL, { identityId: id })
    return { ok: true }
  }
  async configure(tenantId: string, channelId: string) {
    if (!channelId) {
      await this.db.$executeRaw`DELETE FROM "SystemSender" WHERE id=1`
      return { ok: true }
    }
    const c=(await availableChannels(this.db,tenantId)).find(item=>item.channelId===channelId)
    if(!c?.ready)throw invalid()
    const n=await this.db.$executeRaw`INSERT INTO "SystemSender"(id,"tenantId","channelId") SELECT 1,id,${channelId} FROM "Tenant" WHERE id=${tenantId} AND status='ACTIVE'
   ON CONFLICT (id) DO UPDATE SET "tenantId"=excluded."tenantId","channelId"=excluded."channelId","failedAt"=NULL,"lastSent"=NULL`
    if (!n) throw invalid()
    return { ok: true }
  }
  async list(user: AccessTokenPayload) {
    const data = await this.db.$queryRaw<Array<Invite & { status: string }>>`
   SELECT i.*,r.name AS role,CASE WHEN "acceptedAt" IS NOT NULL THEN 'accepted' WHEN "revokedAt" IS NOT NULL THEN 'revoked' WHEN "expiresAt"<=now() THEN 'expired' WHEN "openedAt" IS NOT NULL THEN 'opened' WHEN "sentAt" IS NOT NULL THEN 'sent' ELSE 'pending' END AS status
   FROM "PhoneInvite" i JOIN "Role" r ON r.id=i."roleId" AND r."tenantId"=i."tenantId"
   WHERE i."tenantId"=${user.tenantId} ORDER BY "createdAt" DESC`
    return data
      .filter((row) => getRoleWeight(row.role) <= getRequesterRoleWeight(user.role))
      .map((row) => ({ ...row, link: ['opened', 'sent', 'pending'].includes(row.status) ? link(row.id) : null }))
  }
  async invite(user: AccessTokenPayload, input: { name: string; phone: string; role: string }) {
    const phone = phoneNumber(input.phone)
    const tenantId = user.tenantId
    const role = await this.db.role.findFirst({ where: { tenantId, name: input.role } })
    if (!role || getRoleWeight(role.name) > getRequesterRoleWeight(user.role)) throw new ForbiddenException()
    const members = await this.db.$queryRaw<
      unknown[]
    >`SELECT 1 FROM "PhoneIdentity" p JOIN "User" u ON p."identityId"=u."identityId" WHERE u."tenantId"=${tenantId} AND u."deletedAt" IS NULL AND p.phone=${phone}`
    if (members.length) throw new ConflictException('ALREADY_MEMBER')
    await this.limit('invite:' + user.userId, 30, 3600)
    await this.limit('target:' + phone, 4, 3600)
    const id = randomUUID()
    const changed = await this.db
      .$executeRaw`INSERT INTO "PhoneInvite"(id,"tenantId","roleId",phone,name) VALUES(${id},${tenantId},${role.id},${phone},${input.name})
  ON CONFLICT ("tenantId",phone) DO UPDATE SET id=excluded.id,"roleId"=excluded."roleId",name=excluded.name,"createdAt"=now(),"expiresAt"=excluded."expiresAt","sentAt"=NULL,"revokedAt"=NULL,"openedAt"=NULL,"acceptedAt"=NULL
  WHERE ${user.role}='ADMIN' OR "PhoneInvite"."roleId" IN (SELECT id FROM "Role" WHERE "tenantId"=${tenantId} AND name IN ('SALES_REP','MANAGER'))`
    if (!changed) throw new ForbiddenException()
    let sent = false
    try {
      await this.send(
        phone,
        'Вас пригласили в CRM. Проверьте название компании перед регистрацией. Ссылка действует 72 часа. ' + link(id),
      )
      sent = true
    } catch {
      sent = false
    }
    if (sent) await this.db.$executeRaw`UPDATE "PhoneInvite" SET "sentAt"=now() WHERE id=${id}`
    return { link: link(id), sent }
  }
  async revoke(user: AccessTokenPayload, id: string) {
    const count = await this.db
      .$executeRaw`UPDATE "PhoneInvite" i SET "revokedAt"=now() FROM "Role" r WHERE i.id=${id} AND i."tenantId"=${user.tenantId} AND i."acceptedAt" IS NULL AND r.id=i."roleId" AND r."tenantId"=i."tenantId" AND (${user.role}='ADMIN' OR r.name IN ('SALES_REP','MANAGER'))`
    if (!count) throw invalid()
    return { ok: true }
  }
  async lookup(token: string) {
    const id = token.split('.')[0]
    if (token !== inviteKey(id)) throw invalid()
    const [invite] = await this.db.$queryRaw<
      Invite[]
    >`SELECT i.*,t.name AS company,r.name AS role FROM "PhoneInvite" i JOIN "Tenant" t ON t.id=i."tenantId" AND t.status='ACTIVE' JOIN "Role" r ON r.id=i."roleId" AND r."tenantId"=i."tenantId" WHERE i.id=${id} AND i."expiresAt">now() AND i."revokedAt" IS NULL AND i."acceptedAt" IS NULL`
    if (!invite) throw invalid()
    return invite
  }
  async preview(token: string) {
    const i = await this.lookup(token)
    await this.db.$executeRaw`UPDATE "PhoneInvite" SET "openedAt"=coalesce("openedAt",now()) WHERE id=${i.id}`
    return {
      name: i.name,
      company: i.company,
      role: i.role,
      phone: '+' + i.phone.slice(0, 3) + ' ••• •• ' + i.phone.slice(-4),
    }
  }
  private async binding(phone: string) {
    const [b] = await this.db.$queryRaw<
      { identityId: string }[]
    >`SELECT p."identityId" FROM "PhoneIdentity" p JOIN "Identity" i ON i.id=p."identityId" AND i."disabledAt" IS NULL WHERE p.phone=${phone}`
    return b?.identityId
  }
  async otp(kind: 'invite' | 'reset', value: string) {
    const invite = kind === 'invite' ? await this.lookup(value) : null
    const phone = invite?.phone ?? phoneNumber(value)
    await this.limit('otp:' + phone, 1, 60)
    await this.limit('otp-hour:' + phone, 6, 3600)
    await this.limit('total', 300, 3600)
    const identityId = await this.binding(phone)
    if (!invite && !identityId) return { ok: true }
    const scope = kind + ':' + (invite?.id ?? identityId) + ':' + phone
    const code = randomInt(100000, 1000000).toString()
    const key = 'phone:otp:' + sign(scope)
    await this.redis
      .getClient()
      .multi()
      .del(key + ':attempts')
      .set(key, sign(scope + ':' + code), 'EX', 300)
      .exec()
    try {
      await this.send(
        phone,
        (invite ? 'Подтверждение приглашения' : 'Восстановление пароля') +
          '. Код ' +
          code +
          '. Действует 5 минут. Никому его не сообщайте.',
      )
    } catch (e) {
      await this.redis.delete(key)
      if (invite) throw e
    }
    return { ok: true }
  }
  private async consume(scope: string, phone: string, code: string) {
    await this.limit('check:' + phone, 10, 300)
    const key = 'phone:otp:' + sign(scope)
    const ok = await this.redis.getClient().eval(
      `
    local v=redis.call('GET',KEYS[1])
    if not v then return 0 end
    if v==ARGV[1] then redis.call('DEL',KEYS[1],KEYS[2]);return 1 end
    local n=redis.call('INCR',KEYS[2]); redis.call('EXPIRE',KEYS[2],300)
    if n>=5 then redis.call('DEL',KEYS[1],KEYS[2]) end
    return 0`,
      2,
      key,
      key + ':attempts',
      sign(scope + ':' + code),
    )
    if (!ok) throw badCode()
  }
  async verify(token: string, code: string) {
    const i = await this.lookup(token)
    await this.consume('invite:' + i.id + ':' + i.phone, i.phone, code)
    const ticket = randomUUID()
    await this.redis.set('phone:verified:' + ticket, token, 600)
    return { ticket, existing: !!(await this.binding(i.phone)) }
  }
  async reset(value: string, code: string, password: string) {
    const phone = phoneNumber(value)
    const id = await this.binding(phone)
    if (!id) throw badCode()
    await this.consume('reset:' + id + ':' + phone, phone, code)
    const hash = await this.hasher.hash(password)
    await this.db.$transaction(async (tx) => {
      const changed =
        await tx.$executeRaw`UPDATE "Identity" SET password=${hash} WHERE id=${id} AND "disabledAt" IS NULL AND EXISTS(SELECT 1 FROM "PhoneIdentity" WHERE "identityId"=${id} AND phone=${phone} FOR UPDATE)`
      if (!changed) throw badCode()
      await tx.workspaceSession.deleteMany({ where: { identityId: id } })
    })
    await this.redis.deleteUserRefreshSessions(id)
    await this.redis.publish(SESSION_REVOKED_CHANNEL, { identityId: id })
    return { ok: true }
  }
  async accept(ticket: string, name: string, password?: string, google?: Google, existingEmail?: string) {
    const token = await this.redis.get('phone:verified:' + ticket)
    if (!token) throw badCode()
    const invite = await this.lookup(token)
    const { tenantId, roleId, phone } = invite
    const bound = await this.binding(phone)
    if (google && !google.emailVerified) throw invalid()
    const provider = google
      ? await this.db.account.findUnique({
          where: { provider_providerAccountId: { provider: 'google', providerAccountId: google.providerAccountId } },
        })
      : null
    if (bound && google && provider?.identityId !== bound) throw new ConflictException('SIGN_IN_EXISTING')
    const id = bound ?? provider?.identityId
    const prior = id
      ? await this.db.identity.findUnique({ where: { id, disabledAt: null } })
      : existingEmail
        ? await this.db.identity.findUnique({ where: { email: existingEmail, disabledAt: null } })
        : null
    if ((id || existingEmail) && !prior) throw invalid()
    if (prior && !google && (!password || !prior.password || !(await this.hasher.compare(password, prior.password))))
      throw new BadRequestException('WRONG_PASSWORD')
    if (!prior && google && (await this.db.identity.findUnique({ where: { email: google.email } })))
      throw new ConflictException('SIGN_IN_EXISTING')
    if (!google && !password) throw invalid()
    const hash = prior || !password ? null : await this.hasher.hash(password)
    const result = await this.db.$transaction(async (tx) => {
      const locked = await tx.$executeRaw`UPDATE "PhoneInvite" i SET "acceptedAt"=now() FROM "Role" r,"Tenant" t
      WHERE i.id=${invite.id} AND i."tenantId"=${tenantId} AND r.id=i."roleId" AND r."tenantId"=i."tenantId" AND t.id=i."tenantId" AND t.status='ACTIVE' AND i."revokedAt" IS NULL AND i."acceptedAt" IS NULL AND i."expiresAt">now()`
      if (!locked) throw invalid()
      const identity =
        prior ??
        (await tx.identity.create({
          data: {
            name,
            email: google?.email ?? randomUUID() + '@phone.invalid',
            password: hash,
            ...(google
              ? { accounts: { create: { provider: 'google', providerAccountId: google.providerAccountId } } }
              : {}),
          },
        }))
      const [active] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "Identity" WHERE id=${identity.id} AND "disabledAt" IS NULL AND password IS NOT DISTINCT FROM ${identity.password} FOR UPDATE`
      if (!active) throw invalid()
      const [current] = await tx.$queryRaw<
        { phone: string }[]
      >`SELECT phone FROM "PhoneIdentity" WHERE "identityId"=${identity.id} FOR UPDATE`
      if (current && current.phone !== phone) throw new ConflictException('PHONE_BOUND')
      if (!current) {
        const added =
          await tx.$executeRaw`INSERT INTO "PhoneIdentity" ("identityId",phone) VALUES (${identity.id},${phone}) ON CONFLICT DO NOTHING`
        if (!added) throw new ConflictException('PHONE_BOUND')
      }
      const previous = await tx.user.findUnique({
        where: { tenantId_identityId: { tenantId, identityId: identity.id } },
      })
      if (previous && !previous.deletedAt) throw new ConflictException('ALREADY_MEMBER')
      const data = { name, email: identity.email, roleId, deletedAt: null }
      const member = previous
        ? await tx.user.update({ where: { id: previous.id }, data })
        : await tx.user.create({ data: { ...data, tenantId, identityId: identity.id } })
      const first =
        await tx.$executeRaw`UPDATE "PhoneIdentity" SET "welcomedAt"=now() WHERE "identityId"=${identity.id} AND "welcomedAt" IS NULL`
      return { userId: identity.id, memberId: member.id, first: !!first }
    })
    await this.redis.delete('phone:verified:' + ticket)
    return result
  }
}
